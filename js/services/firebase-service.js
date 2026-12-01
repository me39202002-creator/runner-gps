/**
 * @file firebase-service.js
 * @description 資料處理層：負責 Firebase Realtime Database 實體連線、座標同步與在線 Presence 機制
 * 完全與 UI 及地圖渲染解耦，僅透過回呼函式 (Callbacks) 與自訂事件傳遞資料。
 */

import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-auth.js';
import {
  getDatabase,
  ref,
  set,
  get,
  update,
  remove,
  query,
  orderByChild,
  startAt,
  onValue,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  off,
  onDisconnect,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.8.0/firebase-database.js';
import { hashRoomPassword } from '../security.js';

class FirebaseService {
  constructor() {
    this.app = null;
    this.auth = null;
    this.db = null;
    this.currentUser = null;
    this.currentRoomId = null;
    this.currentRunnerId = null;
    this.runnersRef = null;
    this.metaRef = null;
    this.messagesRef = null;
    this.messagesQueryRef = null;
    this.connectedRef = null;
    this.isInitialized = false;
    this.isConnected = false;
    this.ownChatLogCache = new Map(); // roomId -> { synced: boolean, timestamps: Map<msgId, number> }

    // 回呼函式儲存
    this.onRunnerUpdatedCallback = null;
    this.onRunnerRemovedCallback = null;
    this.onConnectionStatusChangeCallback = null;
  }

  /**
   * 初始化 Firebase 應用與 Realtime Database
   * @param {Object} firebaseConfig 
   * @returns {boolean}
   */
  init(firebaseConfig) {
    if (!firebaseConfig || !firebaseConfig.apiKey || !firebaseConfig.databaseURL) {
      console.warn('[FirebaseService] 缺少必要的 Firebase 設定參數');
      return false;
    }

    try {
      this.app = initializeApp(firebaseConfig);
      this.auth = getAuth(this.app);
      this.db = getDatabase(this.app);
      this.isInitialized = true;

      // 預先於背景執行匿名認證，確保連線具備有效 auth.uid
      this.ensureAuthenticated().catch((err) => {
        console.warn('[FirebaseService] 預先匿名認證排程:', err);
      });

      // 監聽本機與 Firebase RTDB 伺服器之連線狀態 (.info/connected)
      this.connectedRef = ref(this.db, '.info/connected');
      onValue(this.connectedRef, (snapshot) => {
        this.isConnected = snapshot.val() === true;
        if (this.isConnected && this.currentRoomId && this.currentRunnerId) {
          // 當手機解鎖、網路喚醒或重連時，即刻重新掛載 onDisconnect 並將自己設定為在線 (isOnline: true)
          try {
            const myRunnerRef = ref(this.db, `rooms/${this.currentRoomId}/runners/${this.currentRunnerId}`);
            onDisconnect(myRunnerRef).update({
              isOnline: false,
              lastSeen: serverTimestamp()
            });
            update(myRunnerRef, {
              isOnline: true,
              lastSeen: serverTimestamp()
            });
          } catch (e) {
            console.warn('[FirebaseService] 重連狀態恢復警告:', e);
          }
        }
        if (typeof this.onConnectionStatusChangeCallback === 'function') {
          this.onConnectionStatusChangeCallback(this.isConnected);
        }
      });

      console.log('[FirebaseService] 初始化成功');
      return true;
    } catch (err) {
      console.error('[FirebaseService] 初始化失敗:', err);
      return false;
    }
  }

  /**
   * 註冊連線狀態改變回呼
   */
  onConnectionChange(callback) {
    this.onConnectionStatusChangeCallback = callback;
    if (this.isInitialized) {
      callback(this.isConnected);
    }
  }

  /**
   * 確保目前處於已驗證狀態 (若尚未驗證則自動發起匿名驗證)
   * 取得由 Google 官方核發且無法假造的唯一 auth.uid
   * @returns {Promise<Object>} Firebase User 物件
   */
  async ensureAuthenticated() {
    if (!this.auth) throw new Error('Firebase Auth 尚未初始化');
    if (this.auth.currentUser) {
      this.currentUser = this.auth.currentUser;
      return this.currentUser;
    }

    try {
      const credential = await signInAnonymously(this.auth);
      this.currentUser = credential.user;
      console.log(`[FirebaseService] 匿名身分認證成功，UID: ${this.currentUser.uid}`);
      return this.currentUser;
    } catch (err) {
      console.error('[FirebaseService] 匿名認證失敗:', err);
      throw err;
    }
  }

  /**
   * 驗證房間密碼並加入小隊 (整合匿名 UID 與 SHA-256 密碼防護)
   * @param {string} roomId 房間 ID
   * @param {string} roomName 房間名稱 (自訂)
   * @param {string|null} password 房間密碼 (可為空)
   * @param {Object} runnerInfo 跑友資訊
   * @returns {Promise<{success: boolean, isNewRoom?: boolean, roomName?: string, reason?: string}>}
   */
  async verifyAndJoinRoom(roomId, roomName, password, runnerInfo) {
    if (!this.db) throw new Error('Firebase 尚未初始化');

    // 1. 確保匿名認證完成，並將 runnerInfo.id 綁定至系統驗證之 auth.uid
    const user = await this.ensureAuthenticated();
    if (user && user.uid) {
      runnerInfo.id = user.uid;
    }

    const metaRef = ref(this.db, `rooms/${roomId}/metadata`);
    const snapshot = await get(metaRef);

    if (!snapshot.exists()) {
      // 房間尚不存在，建立新房間，計算密碼之 SHA-256 雜湊
      const passwordHash = password ? await hashRoomPassword(password, roomId) : null;
      const metadata = {
        name: roomName || '跑友即時小隊',
        passwordHash: passwordHash, // 僅儲存加鹽雜湊，絕不存明文
        hasPassword: !!passwordHash,
        captainId: runnerInfo.id,
        creatorId: runnerInfo.id,
        createdAt: serverTimestamp()
      };
      await set(metaRef, metadata);
      runnerInfo.isCaptain = true;
      await this.joinRoom(roomId, runnerInfo);
      return {
        success: true,
        isNewRoom: true,
        roomName: metadata.name,
        hasPassword: metadata.hasPassword,
        captainId: runnerInfo.id,
        isCaptain: true
      };
    } else {
      // 房間已存在，透過 SHA-256 雜湊進行安全密碼驗證
      const metadata = snapshot.val();
      if (metadata.hasPassword) {
        const inputHash = password ? await hashRoomPassword(password, roomId) : null;
        // 相容歷史房間資料 (若含有 passwordHash 優先使用雜湊比對；若為舊版明文則向下相容)
        const isMatch = (metadata.passwordHash && inputHash === metadata.passwordHash) ||
                        (!metadata.passwordHash && metadata.password && String(password).trim() === String(metadata.password).trim());

        if (!isMatch) {
          return {
            success: false,
            reason: 'WRONG_PASSWORD',
            roomName: metadata.name,
            hasPassword: true
          };
        }
      }

      // 嚴格判定隊長身份：隊長只有一人，先加入的是隊長
      let currentCaptainId = metadata.captainId || metadata.creatorId;

      // 若資料庫尚未指定 captainId，或原本隊長已不在房間，檢查房間內最早加入的在線跑友
      const runnersSnap = await get(ref(this.db, `rooms/${roomId}/runners`));
      const existingRunners = runnersSnap.exists() ? runnersSnap.val() : {};

      if (!currentCaptainId || !existingRunners[currentCaptainId]) {
        let earliestJoinedTime = Infinity;
        let earliestRunnerId = null;

        Object.entries(existingRunners).forEach(([rid, r]) => {
          if (r.isOnline !== false) {
            const jt = r.joinedAt || r.createdAt || Infinity;
            if (jt < earliestJoinedTime) {
              earliestJoinedTime = jt;
              earliestRunnerId = rid;
            }
          }
        });

        // 若無其他在線跑友，則此人就是最早也是唯一的隊長
        currentCaptainId = earliestRunnerId || runnerInfo.id;
        if (currentCaptainId === runnerInfo.id) {
          try {
            await update(metaRef, { captainId: currentCaptainId });
          } catch (e) {}
        }
      }

      const isCaptain = (currentCaptainId === runnerInfo.id);
      runnerInfo.isCaptain = isCaptain;

      // 只有隊長才擁有更新房間名稱之特權 (嚴格符合後端安全規則，隊友加入時不越權寫入)
      if (isCaptain && roomName && roomName !== '跑友即時小隊' && roomName !== metadata.name) {
        try {
          await update(metaRef, { name: roomName, updatedAt: serverTimestamp() });
          metadata.name = roomName;
        } catch (e) {
          console.warn('[FirebaseService] 隊長更新房間名稱警告:', e);
        }
      }

      await this.joinRoom(roomId, runnerInfo);
      return {
        success: true,
        isNewRoom: false,
        roomName: metadata.name || roomName,
        hasPassword: metadata.hasPassword,
        captainId: currentCaptainId,
        isCaptain: isCaptain
      };
    }
  }

  /**
   * 隊長更新小隊設定 (名稱、代碼、密碼) - 密碼採 SHA-256 加鹽儲存
   * @param {string} roomId 
   * @param {string} newName 
   * @param {string|null} newPassword 
   */
  async updateRoomMetadata(roomId, newName, newPassword) {
    if (!this.db) throw new Error('Firebase 尚未初始化');
    const metaRef = ref(this.db, `rooms/${roomId}/metadata`);
    const passwordHash = newPassword ? await hashRoomPassword(newPassword, roomId) : null;

    const payload = {
      name: newName || '跑友即時小隊',
      passwordHash: passwordHash,
      password: null, // 主動覆蓋清空歷史舊版明文
      hasPassword: !!passwordHash,
      updatedAt: serverTimestamp()
    };

    await update(metaRef, payload);
  }

  /**
   * 監聽小隊設定變更 (過濾隱藏密碼雜湊，僅向隊友廣播安全欄位)
   */
  subscribeToRoomMetadata(roomId, onMetadataUpdated) {
    if (!this.db || !roomId) return;
    if (this.metaRef) {
      try { off(this.metaRef); } catch (e) {}
      this.metaRef = null;
    }
    this.metaRef = ref(this.db, `rooms/${roomId}/metadata`);
    onValue(this.metaRef, (snapshot) => {
      if (snapshot.exists()) {
        const rawData = snapshot.val();
        // 敏感防護：剔除任何密碼或雜湊資訊，防止在隊友客戶端記憶體洩漏
        const safeData = {
          name: rawData.name || '跑友即時小隊',
          hasPassword: !!rawData.hasPassword,
          captainId: rawData.captainId,
          creatorId: rawData.creatorId,
          updatedAt: rawData.updatedAt
        };
        if (typeof onMetadataUpdated === 'function') {
          onMetadataUpdated(safeData);
        }
      }
    });
  }

  /**
   * 加入特定跑步房間並設定 Presence (在線狀態與離線保護)
   * @param {string} roomId 房間 ID
   * @param {Object} runnerInfo 跑友資訊 { id, name, color, avatar }
   */
  async joinRoom(roomId, runnerInfo) {
    if (!this.db) throw new Error('Firebase 尚未初始化');
    if (!roomId || !runnerInfo || !runnerInfo.id) throw new Error('加入房間參數不合法');

    this.currentRoomId = roomId;
    this.currentRunnerId = runnerInfo.id;

    const myRunnerRef = ref(this.db, `rooms/${roomId}/runners/${runnerInfo.id}`);

    // 設定離線保護 (onDisconnect): 斷線時自動將 isOnline 改為 false
    const disconnectRef = onDisconnect(myRunnerRef);
    await disconnectRef.update({
      isOnline: false,
      lastSeen: serverTimestamp()
    });

    // 寫入上線初始狀態
    const initialData = {
      id: runnerInfo.id,
      name: runnerInfo.name,
      color: runnerInfo.color,
      avatar: runnerInfo.avatar || '🏃',
      battery: runnerInfo.battery ?? null,
      isOnline: true,
      isCaptain: !!runnerInfo.isCaptain,
      joinedAt: serverTimestamp(),
      lastSeen: serverTimestamp()
    };

    await update(myRunnerRef, initialData);
    console.log(`[FirebaseService] 已加入房間 ${roomId}，跑友 ID: ${runnerInfo.id}`);
  }

  /**
   * 上報本機即時 GPS 座標至資料庫
   * @param {Object} coordsData { lat, lng, accuracy, speed, heading, battery }
   */
  async updateLocation(coordsData) {
    if (!this.db || !this.currentRoomId || !this.currentRunnerId) return;

    const myRunnerRef = ref(this.db, `rooms/${this.currentRoomId}/runners/${this.currentRunnerId}`);
    const updatePayload = {
      lat: coordsData.lat,
      lng: coordsData.lng,
      accuracy: coordsData.accuracy ?? null,
      speed: coordsData.speed ?? null,
      heading: coordsData.heading ?? null,
      totalDistanceMeters: coordsData.totalDistanceMeters ?? null,
      battery: coordsData.battery ?? null,
      updatedAt: serverTimestamp(),
      isOnline: true
    };

    try {
      await update(myRunnerRef, updatePayload);
    } catch (err) {
      console.error('[FirebaseService] 座標上傳失敗:', err);
    }
  }

  /**
   * 發送一鍵跑步快捷語音/泡泡喊話至小隊
   * 回傳 { ok, shout } 以便聊天室以相同 shout.id 雙軌同步與去重
   * @param {string} text 喊話內容
   * @param {string} type 喊話類型 (cheer, wait, supply, warning, turnaround, sos, custom)
   * @param {string|null} targetRunnerId 目標跑友 ID (null 代表對全隊喊話)
   * @returns {Promise<{ ok: boolean, shout: Object }>}
   */
  async sendQuickShout(text, type = 'cheer', targetRunnerId = null) {
    const nowTs = Date.now();
    const shoutPayload = {
      id: `${nowTs}_${Math.random().toString(36).substring(2, 7)}`,
      text: String(text).slice(0, 50),
      type: type || 'cheer',
      targetRunnerId: targetRunnerId || null,
      timestamp: serverTimestamp(),
      localTimestamp: nowTs
    };

    if (!this.db || !this.currentRoomId || !this.currentRunnerId) {
      return { ok: false, shout: shoutPayload };
    }

    const myRunnerRef = ref(this.db, `rooms/${this.currentRoomId}/runners/${this.currentRunnerId}`);

    try {
      await update(myRunnerRef, {
        latestShout: shoutPayload,
        updatedAt: serverTimestamp()
      });
      return { ok: true, shout: shoutPayload };
    } catch (err) {
      console.error('[FirebaseService] 發送跑友喊話失敗:', err);
      return { ok: false, shout: shoutPayload };
    }
  }

  /**
   * 訂閱該房間所有跑友的變更 (即時資料串流)
   * @param {string} roomId 
   * @param {Function} onRunnerUpdated (runnerId, runnerData)
   * @param {Function} onRunnerRemoved (runnerId)
   */
  subscribeToRoom(roomId, onRunnerUpdated, onRunnerRemoved) {
    if (!this.db) throw new Error('Firebase 尚未初始化');
    // 僅清理先前的 runnersRef 監聽，避免拆掉已建立的 metadata 或軌道 B messages 監聽（完整清理保留給 leaveRoom/unsubscribe）
    if (this.runnersRef) {
      try { off(this.runnersRef); } catch (e) {}
      this.runnersRef = null;
    }

    this.onRunnerUpdatedCallback = onRunnerUpdated;
    this.onRunnerRemovedCallback = onRunnerRemoved;
    this.runnersRef = ref(this.db, `rooms/${roomId}/runners`);

    // 監聽新增跑友
    onChildAdded(this.runnersRef, (snapshot) => {
      const runnerId = snapshot.key;
      const runnerData = snapshot.val();
      if (typeof this.onRunnerUpdatedCallback === 'function') {
        this.onRunnerUpdatedCallback(runnerId, runnerData);
      }
    });

    // 監聽跑友位置或屬性變更
    onChildChanged(this.runnersRef, (snapshot) => {
      const runnerId = snapshot.key;
      const runnerData = snapshot.val();
      if (typeof this.onRunnerUpdatedCallback === 'function') {
        this.onRunnerUpdatedCallback(runnerId, runnerData);
      }
    });

    // 監聽跑友退出
    onChildRemoved(this.runnersRef, (snapshot) => {
      const runnerId = snapshot.key;
      if (typeof this.onRunnerRemovedCallback === 'function') {
        this.onRunnerRemovedCallback(runnerId);
      }
    });
  }

  /**
   * 發送線上心跳包 (Heartbeat)，防止靜止休息時被誤判超時
   * @param {Object|null} batteryInfo
   */
  async sendHeartbeat(batteryInfo = null) {
    if (!this.db || !this.currentRoomId || !this.currentRunnerId) return;
    const myRunnerRef = ref(this.db, `rooms/${this.currentRoomId}/runners/${this.currentRunnerId}`);
    try {
      const payload = {
        isOnline: true,
        lastSeen: serverTimestamp(),
        updatedAt: serverTimestamp()
      };
      if (batteryInfo != null) {
        payload.battery = batteryInfo;
      }
      await update(myRunnerRef, payload);
    } catch (e) {
      // 斷線時忽略
    }
  }

  /**
   * 隊長將特定跑友移出小隊
   * @param {string} roomId 
   * @param {string} runnerId 
   */
  async kickRunner(roomId, runnerId) {
    if (!this.db || !roomId || !runnerId) return;
    const runnerRef = ref(this.db, `rooms/${roomId}/runners/${runnerId}`);
    await remove(runnerRef);
  }

  /**
   * 主動退出房間並清除監聽
   */
  async leaveRoom() {
    if (this.db && this.currentRoomId && this.currentRunnerId) {
      const roomId = this.currentRoomId;
      const runnerId = this.currentRunnerId;
      const myRunnerRef = ref(this.db, `rooms/${roomId}/runners/${runnerId}`);
      try {
        await onDisconnect(myRunnerRef).cancel();
        await update(myRunnerRef, {
          isOnline: false,
          lastSeen: serverTimestamp()
        });

        // 隊長傳承機制：若退出的正是隊長，自動傳承給下一個最早加入的在線跑友
        const metaRef = ref(this.db, `rooms/${roomId}/metadata`);
        const metaSnap = await get(metaRef);
        if (metaSnap.exists()) {
          const meta = metaSnap.val();
          if (meta.captainId === runnerId) {
            const runnersSnap = await get(ref(this.db, `rooms/${roomId}/runners`));
            if (runnersSnap.exists()) {
              const allRunners = runnersSnap.val();
              let nextCaptainId = null;
              let earliestTime = Infinity;

              Object.entries(allRunners).forEach(([rid, r]) => {
                if (rid !== runnerId && r.isOnline !== false) {
                  const jt = r.joinedAt || r.createdAt || Infinity;
                  if (jt < earliestTime) {
                    earliestTime = jt;
                    nextCaptainId = rid;
                  }
                }
              });

              if (nextCaptainId) {
                await update(metaRef, { captainId: nextCaptainId });
                await update(ref(this.db, `rooms/${roomId}/runners/${nextCaptainId}`), { isCaptain: true });
                console.log(`[FirebaseService] 隊長已傳承給最早加入的隊友: ${nextCaptainId}`);
              }
            }
          }
        }
      } catch (err) {
        console.warn('[FirebaseService] 離線狀態註記錯誤:', err);
      }
    }
    this.unsubscribe();
    this.currentRoomId = null;
    this.currentRunnerId = null;
  }

  /**
   * 檢查目前是否具備 Firebase 雲端 Runner Relay 同步能力（已初始化且通過匿名認證）
   */
  canUseRunnerRelay() {
    return !!(this.db && this.auth && this.auth.currentUser);
  }

  /**
   * 雙軌雲端寫入聊天室訊息（免更新 Firebase Console 規則即可跨手機即時同步）：
   * - 軌道 A（Runner Relay）：寫入 rooms/{roomId}/runners/{senderId}/chatLog/{msgId}，
   *   並順手將該跑友 chatLog 內超過 1 小時的過期鍵值設為 null 一併修剪，避免節點膨脹。
   * - 軌道 B（Shared Stream）：同時嘗試寫入 rooms/{roomId}/messages/{msgId}（若規則尚未部署則靜默容錯）。
   * 只要軌道 A 或軌道 B 任一成功即回傳 { ok: true, mode: 'cloud' }。
   * @param {string} roomId
   * @param {Object} messagePayload
   * @returns {Promise<{ ok: boolean, mode?: string, tracks?: Object, reason?: string }>}
   */
  async sendRoomMessage(roomId, messagePayload) {
    if (!this.db || !roomId || !messagePayload || !messagePayload.id) {
      return { ok: false, reason: 'NOT_INITIALIZED' };
    }

    const ONE_HOUR_MS = 60 * 60 * 1000;
    let senderId = null;

    try {
      const user = await this.ensureAuthenticated();
      senderId = (user && user.uid) ? user.uid : (this.currentRunnerId || messagePayload.senderId);
    } catch (err) {
      return { ok: false, reason: (err && (err.code || err.message)) || 'AUTH_FAILED' };
    }

    const safeMsgId = String(messagePayload.id).replace(/[.#$\[\]\/]/g, '_').slice(0, 64);
    const nowTs = Number(messagePayload.localTimestamp) || Date.now();
    const cutoff = Date.now() - ONE_HOUR_MS;

    const payload = {
      id: safeMsgId,
      senderId: String(senderId || 'anon'),
      senderName: String(messagePayload.senderName || '熱血跑友').slice(0, 32),
      senderColor: String(messagePayload.senderColor || '#FF5E1A').slice(0, 16),
      text: String(messagePayload.text || '').slice(0, 200),
      type: ['chat', 'shout', 'system'].includes(messagePayload.type) ? messagePayload.type : 'chat',
      localTimestamp: nowTs,
      timestamp: serverTimestamp()
    };

    // 軌道 A：寫入跑友自有節點 chatLog 並順手修剪 >1 小時舊鍵值
    const writeTrackA = async () => {
      if (!senderId) throw new Error('NO_SENDER_ID');
      const chatLogRef = ref(this.db, `rooms/${roomId}/runners/${senderId}/chatLog`);
      let roomCache = this.ownChatLogCache.get(roomId);
      if (!roomCache) {
        roomCache = { synced: false, timestamps: new Map() };
        this.ownChatLogCache.set(roomId, roomCache);
      }

      // 首次寫入該房間時讀取雲端既有 chatLog，一併清掉跨工作階段遺留的 >1 小時過期訊息
      if (!roomCache.synced) {
        try {
          const snap = await get(chatLogRef);
          if (snap.exists()) {
            const existing = snap.val();
            if (existing && typeof existing === 'object') {
              Object.entries(existing).forEach(([k, v]) => {
                const ts = v && (Number(v.localTimestamp) || Number(v.timestamp)) || 0;
                roomCache.timestamps.set(k, ts);
              });
            }
          }
          roomCache.synced = true;
        } catch (e) {
          // 讀取失敗不阻斷寫入
        }
      }

      const patch = {};
      for (const [key, ts] of roomCache.timestamps.entries()) {
        if (ts < cutoff) {
          patch[key] = null;
          roomCache.timestamps.delete(key);
        }
      }
      patch[safeMsgId] = payload;
      await update(chatLogRef, patch);
      roomCache.timestamps.set(safeMsgId, nowTs);
      return true;
    };

    // 軌道 B：寫入房間共享 messages 節點（雲端規則尚未更新時靜默容錯）
    const writeTrackB = async () => {
      const msgRef = ref(this.db, `rooms/${roomId}/messages/${safeMsgId}`);
      await set(msgRef, payload);
      return true;
    };

    const [resA, resB] = await Promise.allSettled([writeTrackA(), writeTrackB()]);
    const trackAOk = resA.status === 'fulfilled' && resA.value === true;
    const trackBOk = resB.status === 'fulfilled' && resB.value === true;

    if (trackAOk || trackBOk) {
      return {
        ok: true,
        mode: 'cloud',
        tracks: { runnerRelay: trackAOk, sharedMessages: trackBOk }
      };
    }

    const reasonA = resA.status === 'rejected' ? (resA.reason && (resA.reason.code || resA.reason.message)) : null;
    const reasonB = resB.status === 'rejected' ? (resB.reason && (resB.reason.code || resB.reason.message)) : null;
    const reason = reasonA || reasonB || 'WRITE_FAILED';
    console.warn('[FirebaseService] 雙軌寫入聊天室訊息均受限，降級本機快取:', reason);
    return { ok: false, reason };
  }

  /**
   * 訂閱房間過去 1 小時內之聊天室訊息串流（rooms/{roomId}/messages）
   * 若 messages 節點尚未部署規則（PERMISSION_DENIED），只要已登入且連線至 rooms/{roomId}/runners，
   * 仍回報 canUseRunnerRelay = true 以維持雲端即時同步（透過跑友 chatLog 雙軌中繼），不誤降級純本機模式。
   * @param {string} roomId
   * @param {number} windowMs 時間視窗毫秒數（預設 1 小時）
   * @param {{ onHistory?: Function, onMessage?: Function, onFallback?: Function }} handlers
   */
  async subscribeToRoomMessages(roomId, windowMs = 3600000, handlers = {}) {
    this.unsubscribeRoomMessages();

    const onHistory = typeof handlers.onHistory === 'function' ? handlers.onHistory : () => {};
    const onMessage = typeof handlers.onMessage === 'function' ? handlers.onMessage : () => {};
    const onFallback = typeof handlers.onFallback === 'function' ? handlers.onFallback : () => {};

    if (!this.db || !roomId) {
      onFallback('NOT_INITIALIZED', false);
      return;
    }

    try {
      await this.ensureAuthenticated();
    } catch (err) {
      onFallback((err && err.code) || 'AUTH_FAILED', false);
      return;
    }

    const cutoff = Date.now() - windowMs;
    const baseRef = ref(this.db, `rooms/${roomId}/messages`);
    this.messagesRef = baseRef;

    let initialSnap = null;
    let useIndexedQuery = true;

    try {
      const q = query(baseRef, orderByChild('localTimestamp'), startAt(cutoff));
      this.messagesQueryRef = q;
      initialSnap = await get(q);
    } catch (err) {
      if (this.messagesRef !== baseRef) return;
      const msg = String((err && err.message) || '');
      if (msg.toLowerCase().includes('permission_denied') || (err && err.code === 'PERMISSION_DENIED')) {
        this.unsubscribeRoomMessages();
        onFallback('PERMISSION_DENIED', this.canUseRunnerRelay());
        return;
      }
      // 若雲端尚未部署 .indexOn，降級為讀取節點並由前端過濾 1 小時視窗
      useIndexedQuery = false;
      this.messagesQueryRef = null;
      try {
        initialSnap = await get(baseRef);
      } catch (fallbackErr) {
        if (this.messagesRef !== baseRef) return;
        this.unsubscribeRoomMessages();
        onFallback((fallbackErr && (fallbackErr.code || fallbackErr.message)) || 'READ_FAILED', this.canUseRunnerRelay());
        return;
      }
    }

    // 防止離開或切換房間後，過期非同步請求又把舊房間監聽掛回
    if (this.messagesRef !== baseRef) return;

    const initialList = [];
    const seenIds = new Set();
    if (initialSnap && initialSnap.exists()) {
      initialSnap.forEach((childSnap) => {
        const val = childSnap.val();
        if (!val || typeof val !== 'object') return;
        const ts = Number(val.localTimestamp) || Number(val.timestamp) || 0;
        if (ts >= cutoff) {
          const item = { ...val, id: val.id || childSnap.key, localTimestamp: ts };
          initialList.push(item);
          seenIds.add(item.id);
        }
      });
    }

    initialList.sort((a, b) => (a.localTimestamp || 0) - (b.localTimestamp || 0));
    onHistory(initialList);

    const listenTarget = useIndexedQuery && this.messagesQueryRef ? this.messagesQueryRef : baseRef;
    onChildAdded(
      listenTarget,
      (snapshot) => {
        const val = snapshot.val();
        if (!val || typeof val !== 'object') return;
        const id = val.id || snapshot.key;
        if (seenIds.has(id)) return;
        const ts = Number(val.localTimestamp) || Number(val.timestamp) || 0;
        if (ts < Date.now() - windowMs) return;
        seenIds.add(id);
        onMessage({ ...val, id, localTimestamp: ts });
      },
      (err) => {
        console.warn('[FirebaseService] 共享訊息節點監聽受限，切換為跑友雙軌雲端同步:', err && (err.code || err.message));
        this.unsubscribeRoomMessages();
        onFallback((err && (err.code || err.message)) || 'STREAM_FAILED', this.canUseRunnerRelay());
      }
    );
  }

  /**
   * 取消聊天室訊息監聽
   */
  unsubscribeRoomMessages() {
    if (this.messagesQueryRef) {
      try { off(this.messagesQueryRef); } catch (e) {}
      this.messagesQueryRef = null;
    }
    if (this.messagesRef) {
      try { off(this.messagesRef); } catch (e) {}
      this.messagesRef = null;
    }
  }

  /**
   * 取消資料庫監聽
   */
  unsubscribe() {
    if (this.runnersRef) {
      try { off(this.runnersRef); } catch (e) {}
      this.runnersRef = null;
    }
    if (this.metaRef) {
      try { off(this.metaRef); } catch (e) {}
      this.metaRef = null;
    }
    this.unsubscribeRoomMessages();
    this.onRunnerUpdatedCallback = null;
    this.onRunnerRemovedCallback = null;
  }
}

export const firebaseService = new FirebaseService();
