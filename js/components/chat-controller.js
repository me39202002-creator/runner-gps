/**
 * @file chat-controller.js
 * @description 跑友小隊即時聊天室控制器（1 小時滾動紀錄視窗）
 * 負責：
 * 1. 讀取並即時同步 rooms/{roomId}/messages 過去 1 小時內之聊天與喊話動態。
 * 2. 剛加入小隊的跑友自動載入過去 1 小時隊伍紀錄並呈現脈絡橫幅，每 60 秒自動修剪滿 1 小時過期訊息。
 * 3. 當 Firebase 尚未部署規則（PERMISSION_DENIED）或處於離線/Demo 模式時，無縫降級為按房號隔離之 localStorage 1 小時快取模式。
 * 4. 100% 採用 createSafeElement / textContent / createSvgIcon 渲染，零 innerHTML、零裝飾性 Emoji。
 */

import { createSafeElement, sanitizeColor, sanitizeRunnerName } from '../security.js';
import { createSvgIcon } from './svg-icon.js';
import { firebaseService } from '../services/firebase-service.js';

export const CHAT_WINDOW_MS = 60 * 60 * 1000; // 1 小時滾動視窗
const PRUNE_INTERVAL_MS = 60 * 1000;          // 每 60 秒自動修剪過期訊息
const MAX_MESSAGE_LENGTH = 200;
const MAX_STORED_MESSAGES = 120;
const STORAGE_PREFIX = 'runner_gps_chat_v1_';

class ChatController {
  constructor() {
    this.roomId = null;
    this.roomName = '跑友即時小隊';
    this.selfRunner = null;
    this.isChatActive = false;
    this.syncMode = 'local'; // 'cloud' | 'local'
    this.filterMode = 'all'; // 'all' | 'shout'
    this.unreadCount = 0;
    this.roomJoinedAt = 0;
    this.historyBannerCount = 0;
    this.historyBannerDismissed = false;
    this.messagesMap = new Map();
    this.pruneTimer = null;

    this.elements = {};
    this.onBackToMap = null;
    this.onNotify = null;
    this.boundStorageHandler = null;
  }

  /**
   * 初始化 DOM 參照與事件監聽
   * @param {{ onBackToMap?: Function, onNotify?: Function }} options
   */
  init(options = {}) {
    this.onBackToMap = typeof options.onBackToMap === 'function' ? options.onBackToMap : null;
    this.onNotify = typeof options.onNotify === 'function' ? options.onNotify : null;

    this.elements = {
      backToMapBtn: document.getElementById('btn-chat-back-to-map'),
      roomTitle: document.getElementById('chat-room-title'),
      roomCode: document.getElementById('chat-room-code'),
      syncStatus: document.getElementById('chat-sync-status'),
      msgCount: document.getElementById('chat-msg-count'),
      btnFilterAll: document.getElementById('btn-chat-filter-all'),
      btnFilterShout: document.getElementById('btn-chat-filter-shout'),

      historyBanner: document.getElementById('chat-history-banner'),
      historyBannerText: document.getElementById('chat-history-banner-text'),
      btnDismissHistoryBanner: document.getElementById('btn-chat-dismiss-history'),

      messagesList: document.getElementById('chat-messages-list'),
      chatInput: document.getElementById('chat-input'),
      chatCharCount: document.getElementById('chat-char-count'),
      btnSend: document.getElementById('btn-chat-send'),
      quickReplyContainer: document.getElementById('chat-quick-replies'),

      // 未讀徽章（桌機分頁、手機分頁、地圖懸浮快捷按鈕）
      badgeUnreadDesktop: document.getElementById('badge-chat-unread'),
      badgeUnreadMobile: document.getElementById('badge-chat-unread-mobile'),
      badgeUnreadMap: document.getElementById('badge-map-chat-unread')
    };

    this.bindEvents();
    this.updateCharCount();
    this.updateUnreadBadges();
    this.renderSyncStatus();
    this.renderMessages();
  }

  bindEvents() {
    const el = this.elements;

    if (el.backToMapBtn) {
      el.backToMapBtn.addEventListener('click', () => {
        if (this.onBackToMap) this.onBackToMap();
      });
    }

    if (el.btnFilterAll) {
      el.btnFilterAll.addEventListener('click', () => {
        this.filterMode = 'all';
        this.updateFilterButtons();
        this.renderMessages();
      });
    }

    if (el.btnFilterShout) {
      el.btnFilterShout.addEventListener('click', () => {
        this.filterMode = 'shout';
        this.updateFilterButtons();
        this.renderMessages();
      });
    }

    if (el.btnDismissHistoryBanner) {
      el.btnDismissHistoryBanner.addEventListener('click', () => {
        this.historyBannerDismissed = true;
        this.renderHistoryBanner();
      });
    }

    if (el.chatInput) {
      el.chatInput.addEventListener('input', () => {
        this.updateCharCount();
      });
      el.chatInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          this.handleSubmitInput();
        }
      });
    }

    if (el.btnSend) {
      el.btnSend.addEventListener('click', () => {
        this.handleSubmitInput();
      });
    }

    if (el.quickReplyContainer) {
      el.quickReplyContainer.addEventListener('click', (e) => {
        const btn = e.target.closest('.btn-chat-quick-reply');
        if (!btn) return;
        const replyText = btn.dataset.reply;
        if (replyText) {
          this.sendChatMessage(replyText, 'chat');
        }
      });
    }

    // 跨分頁本機快取即時同步（便於同裝置多分頁測試與本機降級模式）
    this.boundStorageHandler = (e) => {
      if (!this.roomId || e.key !== this.getStorageKey(this.roomId)) return;
      const incoming = this.loadLocalMessages(this.roomId);
      if (incoming.length > 0) {
        this.ingestRemoteMessages(incoming, { source: 'storage' });
      }
    };
    window.addEventListener('storage', this.boundStorageHandler);
  }

  getStorageKey(roomId) {
    return `${STORAGE_PREFIX}${roomId}`;
  }

  sanitizeMessageText(rawText) {
    if (typeof rawText !== 'string') return '';
    const cleaned = rawText.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '').trim();
    return cleaned.slice(0, MAX_MESSAGE_LENGTH);
  }

  getMessageTimestamp(msg) {
    if (!msg || typeof msg !== 'object') return 0;
    const ts = Number(msg.localTimestamp);
    if (Number.isFinite(ts) && ts > 0) return ts;
    const fallback = Number(msg.timestamp);
    return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
  }

  isWithinOneHour(msg, now = Date.now()) {
    const ts = this.getMessageTimestamp(msg);
    if (ts <= 0) return false;
    return (now - ts) <= CHAT_WINDOW_MS;
  }

  isSelfMessage(msg) {
    return !!(this.selfRunner && msg && msg.senderId === this.selfRunner.id);
  }

  /**
   * 自 localStorage 載入指定房間過去 1 小時內訊息，並順手修剪過期資料
   */
  loadLocalMessages(roomId) {
    if (!roomId) return [];
    try {
      const raw = localStorage.getItem(this.getStorageKey(roomId));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];

      const now = Date.now();
      const valid = [];
      let hadExpired = false;

      parsed.forEach((item) => {
        if (!item || typeof item !== 'object') {
          hadExpired = true;
          return;
        }
        const text = this.sanitizeMessageText(item.text);
        if (!text || !this.isWithinOneHour(item, now)) {
          hadExpired = true;
          return;
        }
        const ts = this.getMessageTimestamp(item);
        valid.push({
          id: String(item.id || `local_${ts}_${Math.random().toString(36).slice(2, 7)}`).slice(0, 64),
          senderId: String(item.senderId || 'teammate'),
          senderName: sanitizeRunnerName(item.senderName, '熱血跑友'),
          senderColor: sanitizeColor(item.senderColor, '#FF5E1A'),
          text,
          type: ['chat', 'shout', 'system'].includes(item.type) ? item.type : 'chat',
          localTimestamp: ts
        });
      });

      valid.sort((a, b) => a.localTimestamp - b.localTimestamp);
      const trimmed = valid.slice(-MAX_STORED_MESSAGES);
      if (hadExpired) {
        this.saveLocalMessages(roomId, trimmed);
      }
      return trimmed;
    } catch (err) {
      console.warn('[ChatController] 讀取本機聊天快取失敗:', err);
      return [];
    }
  }

  saveLocalMessages(roomId, list = null) {
    if (!roomId) return;
    try {
      const now = Date.now();
      const source = Array.isArray(list) ? list : Array.from(this.messagesMap.values());
      const valid = source
        .filter((m) => this.isWithinOneHour(m, now))
        .sort((a, b) => this.getMessageTimestamp(a) - this.getMessageTimestamp(b))
        .slice(-MAX_STORED_MESSAGES);
      localStorage.setItem(this.getStorageKey(roomId), JSON.stringify(valid));
    } catch (err) {
      console.warn('[ChatController] 寫入本機聊天快取失敗:', err);
    }
  }

  /**
   * 綁定當前小隊房間並啟動 1 小時紀錄載入、雙軌雲端訂閱與 60 秒過期修剪排程
   */
  attachRoom(roomId, roomName, selfRunner, options = {}) {
    if (!roomId) return;

    const isRoomChanged = this.roomId !== roomId;
    this.roomId = roomId;
    this.roomName = roomName || '跑友即時小隊';
    this.selfRunner = selfRunner ? { ...selfRunner } : null;
    this.messagesMap.clear();
    if (isRoomChanged || !this.roomJoinedAt || options.skipCloud) {
      this.roomJoinedAt = Date.now();
      this.unreadCount = 0;
      this.historyBannerCount = 0;
      this.historyBannerDismissed = false;
    }

    if (this.elements.roomTitle) {
      this.elements.roomTitle.textContent = this.roomName;
    }
    if (this.elements.roomCode) {
      this.elements.roomCode.textContent = this.roomId;
    }

    // 1. 立即載入本機 1 小時紀錄（模擬模式略過舊快取，由 loadMockMessages 接管）
    if (!options.skipCloud) {
      const localHistory = this.loadLocalMessages(roomId);
      localHistory.forEach((msg) => {
        this.messagesMap.set(msg.id, msg);
      });
    }

    this.recomputeHistoryBannerCount();

    this.syncMode = (!options.skipCloud && firebaseService.isInitialized) ? 'cloud' : 'local';
    this.renderSyncStatus();
    this.updateUnreadBadges();
    this.updateFilterButtons();
    this.renderHistoryBanner();
    this.renderMessages(this.isChatActive);

    // 2. 啟動每 60 秒定期修剪過期訊息（滿 1 小時即從畫面與快取移除）
    this.startPruneTimer();

    // 3. 嘗試訂閱 Firebase 房間共享訊息串流；若 messages 規則未部署但 Runner Relay 可用，仍維持雲端即時同步
    if (!options.skipCloud && firebaseService.isInitialized) {
      const targetRoomId = roomId;
      firebaseService.subscribeToRoomMessages(targetRoomId, CHAT_WINDOW_MS, {
        onHistory: (cloudList) => {
          if (this.roomId !== targetRoomId) return;
          this.syncMode = 'cloud';
          this.ingestRemoteMessages(cloudList, { isHistorical: true, suppressToast: true, source: 'cloud-history' });
          this.renderSyncStatus();
        },
        onMessage: (raw) => {
          if (this.roomId !== targetRoomId) return;
          this.syncMode = 'cloud';
          this.ingestRemoteMessages([raw], { source: 'cloud-stream' });
          this.renderSyncStatus();
        },
        onFallback: (_reason, canUseRunnerRelay = false) => {
          if (this.roomId !== targetRoomId) return;
          this.syncMode = canUseRunnerRelay ? 'cloud' : 'local';
          this.renderSyncStatus();
        }
      });
    }
  }

  recomputeHistoryBannerCount() {
    const now = Date.now();
    let count = 0;
    for (const msg of this.messagesMap.values()) {
      if (this.isWithinOneHour(msg, now) && this.getMessageTimestamp(msg) <= this.roomJoinedAt) {
        count += 1;
      }
    }
    this.historyBannerCount = count;
  }

  /**
   * 批次匯入來自房間內其他跑友（chatLog / latestShout / 共享串流）的過去 1 小時訊息
   * - 嚴格過濾 1 小時視窗並依 msg.id 去重（軌道 A / 軌道 B / latestShout / 本機樂觀寫入零重複）
   * - 進房前 1 小時舊紀錄（localTimestamp < roomJoinedAt）：靜默載入並更新歷史橫幅，不洗版 Toast
   * - 進房後隊友即時新訊息（localTimestamp >= roomJoinedAt）：立即渲染、累加未讀並於地圖頁彈出即時 Toast
   * @param {Array<Object>|Object} messages
   * @param {{ isHistorical?: boolean, suppressToast?: boolean, source?: string }} options
   * @returns {{ addedTotal: number, addedHistorical: number, addedLive: number }}
   */
  ingestRemoteMessages(messages, options = {}) {
    const list = Array.isArray(messages) ? messages : (messages ? [messages] : []);
    if (list.length === 0) {
      return { addedTotal: 0, addedHistorical: 0, addedLive: 0 };
    }

    const now = Date.now();
    let addedHistorical = 0;
    let addedLive = 0;
    let newlyUnread = 0;
    let latestToastMsg = null;

    list.forEach((raw) => {
      const normalized = this.normalizeIncomingMessage(raw, now);
      if (!normalized || this.messagesMap.has(normalized.id)) return;

      this.messagesMap.set(normalized.id, normalized);
      const msgTs = this.getMessageTimestamp(normalized);
      const isHistoryItem = options.isHistorical === true || (this.roomJoinedAt > 0 && msgTs < this.roomJoinedAt);

      if (isHistoryItem) {
        addedHistorical += 1;
      } else {
        addedLive += 1;
        if (!this.isSelfMessage(normalized) && !this.isChatActive) {
          newlyUnread += 1;
          // shout 類型由地圖既有喊話邏輯彈出 Toast，此處僅對一般聊天訊息提示避免重複
          if (normalized.type !== 'shout') {
            if (!latestToastMsg || msgTs >= this.getMessageTimestamp(latestToastMsg)) {
              latestToastMsg = normalized;
            }
          }
        }
      }
    });

    const addedTotal = addedHistorical + addedLive;
    if (addedTotal === 0) {
      return { addedTotal: 0, addedHistorical: 0, addedLive: 0 };
    }

    if (this.roomId) {
      this.saveLocalMessages(this.roomId);
    }

    if (addedHistorical > 0) {
      this.recomputeHistoryBannerCount();
      this.renderHistoryBanner();
    }

    if (newlyUnread > 0) {
      this.unreadCount += newlyUnread;
      this.updateUnreadBadges();
    }

    this.renderMessages(this.isChatActive);

    if (latestToastMsg && !options.suppressToast && !this.isChatActive && this.onNotify) {
      this.onNotify(`聊天室｜${latestToastMsg.senderName}：${latestToastMsg.text}`, 'info');
    }

    return { addedTotal, addedHistorical, addedLive };
  }

  normalizeSafeId(rawId, fallbackPrefix, ts) {
    const base = rawId ? String(rawId) : `${fallbackPrefix}_${ts}_${Math.random().toString(36).slice(2, 7)}`;
    return base.replace(/[.#$\[\]\/]/g, '_').slice(0, 64);
  }

  resolveShoutType(rawShoutType, text = '') {
    const allowed = ['cheer', 'wait', 'supply', 'warning', 'turnaround', 'sos', 'custom'];
    if (rawShoutType && allowed.includes(rawShoutType)) return rawShoutType;
    const t = String(text || '');
    if (t.includes('抽筋') || t.includes('求助') || t.toUpperCase().includes('SOS')) return 'sos';
    if (t.includes('路況') || t.includes('紅燈') || t.includes('小心')) return 'warning';
    return null;
  }

  normalizeIncomingMessage(raw, now = Date.now()) {
    if (!raw || typeof raw !== 'object') return null;
    const text = this.sanitizeMessageText(raw.text);
    if (!text || !this.isWithinOneHour(raw, now)) return null;
    const ts = this.getMessageTimestamp(raw);
    const type = ['chat', 'shout', 'system'].includes(raw.type) ? raw.type : 'chat';
    return {
      id: this.normalizeSafeId(raw.id, 'msg', ts),
      senderId: String(raw.senderId || 'teammate'),
      senderName: sanitizeRunnerName(raw.senderName, '熱血跑友'),
      senderColor: sanitizeColor(raw.senderColor, '#FF5E1A'),
      text,
      type,
      shoutType: type === 'shout' ? this.resolveShoutType(raw.shoutType, text) : null,
      localTimestamp: ts
    };
  }

  /**
   * 載入模擬資料集（mock_squad_data.json）中的相對時間訊息，自動過濾 >60 分鐘過期邊界並更新歷史橫幅
   */
  loadMockMessages(mockMessages = []) {
    const now = Date.now();
    const rawList = Array.isArray(mockMessages) ? mockMessages : [];
    this.messagesMap.clear();
    this.historyBannerDismissed = false;
    this.unreadCount = 0;

    const converted = rawList.map((m) => {
      const mins = Number(m.minutesAgo);
      const ts = Number.isFinite(mins) ? (now - mins * 60 * 1000) : this.getMessageTimestamp(m);
      return {
        ...m,
        localTimestamp: ts
      };
    });

    this.roomJoinedAt = now;
    this.ingestRemoteMessages(converted, { isHistorical: true, suppressToast: true, source: 'mock' });
    this.recomputeHistoryBannerCount();
    this.renderHistoryBanner();
    this.renderMessages(this.isChatActive);
    this.updateUnreadBadges();

    const loaded = this.messagesMap.size;
    const filteredExpired = Math.max(0, rawList.length - loaded);
    return { loaded, filteredExpired };
  }

  updateSelfProfile(selfRunner) {
    if (selfRunner) {
      this.selfRunner = { ...selfRunner };
    }
  }

  updateRoomName(roomName) {
    if (!roomName) return;
    this.roomName = roomName;
    if (this.elements.roomTitle) {
      this.elements.roomTitle.textContent = roomName;
    }
  }

  /**
   * 切換是否位於聊天室分頁（進入時立即歸零未讀並捲動至底部）
   */
  setChatActive(active) {
    this.isChatActive = !!active;
    if (this.isChatActive) {
      this.unreadCount = 0;
      this.updateUnreadBadges();
      this.pruneExpiredMessages();
      this.renderMessages(true);
    }
  }

  startPruneTimer() {
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    this.pruneTimer = setInterval(() => {
      this.pruneExpiredMessages();
    }, PRUNE_INTERVAL_MS);
  }

  /**
   * 修剪已超過 1 小時的過期訊息並同步更新畫面與快取
   * @returns {number} 此次移除的過期訊息筆數
   */
  pruneExpiredMessages() {
    const now = Date.now();
    let removed = 0;
    for (const [id, msg] of this.messagesMap.entries()) {
      if (!this.isWithinOneHour(msg, now)) {
        this.messagesMap.delete(id);
        removed += 1;
      }
    }

    if (removed > 0) {
      if (this.roomId) {
        this.saveLocalMessages(this.roomId);
      }
      if (this.messagesMap.size === 0) {
        this.historyBannerCount = 0;
      }
      this.renderHistoryBanner();
      this.renderMessages(false);
    }
    return removed;
  }

  handleSubmitInput() {
    if (!this.elements.chatInput) return;
    const raw = this.elements.chatInput.value;
    const clean = this.sanitizeMessageText(raw);
    if (!clean) {
      const inputEl = this.elements.chatInput;
      inputEl.classList.remove('input-error-shake');
      void inputEl.offsetWidth;
      inputEl.classList.add('input-error-shake');
      if (inputEl._errTimer) clearTimeout(inputEl._errTimer);
      inputEl._errTimer = setTimeout(() => {
        inputEl.classList.remove('input-error-shake');
        inputEl._errTimer = null;
      }, 1200);
      inputEl.focus();
      if (this.onNotify) {
        this.onNotify('請先輸入訊息內容再送出', 'warning');
      }
      return;
    }

    this.elements.chatInput.value = '';
    this.updateCharCount();
    this.sendChatMessage(clean, 'chat');
  }

  /**
   * 發送一般聊天訊息或系統/喊話記錄（透過雙軌雲端寫入同步給房間內所有跑友）
   * @param {string} rawText
   * @param {'chat'|'shout'|'system'} type
   * @param {Object|null} customSender
   * @param {{ customId?: string, customTimestamp?: number, skipCloudWrite?: boolean, shoutType?: string }} options
   */
  async sendChatMessage(rawText, type = 'chat', customSender = null, options = {}) {
    const text = this.sanitizeMessageText(rawText);
    if (!text || !this.roomId) return false;

    const sender = customSender || this.selfRunner || {
      id: 'local_runner',
      name: '熱血跑友',
      color: '#FF5E1A'
    };

    const tsCandidate = Number(options.customTimestamp);
    const now = Number.isFinite(tsCandidate) && tsCandidate > 0 ? tsCandidate : Date.now();
    const msgId = this.normalizeSafeId(options.customId, 'msg', now);
    const safeType = ['chat', 'shout', 'system'].includes(type) ? type : 'chat';

    const msg = {
      id: msgId,
      senderId: String(sender.id || 'local_runner'),
      senderName: sanitizeRunnerName(sender.name, '熱血跑友'),
      senderColor: sanitizeColor(sender.color, '#FF5E1A'),
      text,
      type: safeType,
      shoutType: safeType === 'shout' ? this.resolveShoutType(options.shoutType, text) : null,
      localTimestamp: now
    };

    const isNew = !this.messagesMap.has(msg.id);
    this.messagesMap.set(msg.id, msg);
    this.saveLocalMessages(this.roomId);

    if (isNew && !this.isChatActive && !this.isSelfMessage(msg)) {
      this.unreadCount += 1;
      this.updateUnreadBadges();
    }

    this.renderMessages(this.isChatActive);

    if (!options.skipCloudWrite && firebaseService.isInitialized) {
      const res = await firebaseService.sendRoomMessage(this.roomId, msg);
      if (res && res.ok) {
        if (this.syncMode !== 'cloud') {
          this.syncMode = 'cloud';
          this.renderSyncStatus();
        }
      } else if (!firebaseService.canUseRunnerRelay()) {
        this.syncMode = 'local';
        this.renderSyncStatus();
      }
    }

    return true;
  }

  /**
   * 將跑友快捷/自訂喊話以確定性 ID（shout_{shout.id}）同步寫入雙軌雲端 chatLog 與 1 小時聊天室
   * 保留 shoutType 緊急分級（sos 紅 / warning 琥珀 / 一般橘）。
   */
  async recordShoutMessage(text, senderRunner = null, shoutMeta = null) {
    const rawShoutId = shoutMeta && shoutMeta.id ? String(shoutMeta.id) : null;
    const deterministicId = rawShoutId
      ? (rawShoutId.startsWith('shout_') ? rawShoutId : `shout_${rawShoutId}`)
      : `shout_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    return this.sendChatMessage(text, 'shout', senderRunner || this.selfRunner, {
      customId: deterministicId,
      customTimestamp: shoutMeta && shoutMeta.localTimestamp ? shoutMeta.localTimestamp : undefined,
      shoutType: shoutMeta && (shoutMeta.shoutType || shoutMeta.type) ? (shoutMeta.shoutType || shoutMeta.type) : undefined,
      skipCloudWrite: !!(shoutMeta && shoutMeta.skipCloudWrite)
    });
  }

  updateCharCount() {
    if (!this.elements.chatCharCount || !this.elements.chatInput) return;
    const len = this.elements.chatInput.value.length;
    this.elements.chatCharCount.textContent = `${len} / ${MAX_MESSAGE_LENGTH}`;
    if (len >= MAX_MESSAGE_LENGTH) {
      this.elements.chatCharCount.className = 'telemetry-num text-[10px] font-bold text-[#F87171] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none';
    } else if (len >= 170) {
      this.elements.chatCharCount.className = 'telemetry-num text-[10px] font-bold text-[#FBBF24] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none';
    } else {
      this.elements.chatCharCount.className = 'telemetry-num text-[10px] text-[#8B94A5] absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none';
    }
  }

  updateUnreadBadges() {
    const count = this.unreadCount;
    const label = count > 99 ? '99+' : String(count);
    const hasUnread = count > 0;

    [
      this.elements.badgeUnreadDesktop,
      this.elements.badgeUnreadMobile,
      this.elements.badgeUnreadMap
    ].forEach((badge) => {
      if (!badge) return;
      badge.textContent = label;
      badge.classList.toggle('hidden', !hasUnread);
    });
  }

  updateFilterButtons() {
    const activeCls = 'px-2.5 py-1 rounded-[7px] text-[11px] font-bold bg-[#23272F] text-[#F5F6F8] border border-[#363C47] transition';
    const inactiveCls = 'px-2.5 py-1 rounded-[7px] text-[11px] font-semibold text-[#A4ABB8] hover:text-[#F5F6F8] border border-transparent transition';

    if (this.elements.btnFilterAll) {
      const active = this.filterMode === 'all';
      this.elements.btnFilterAll.className = active ? activeCls : inactiveCls;
      this.elements.btnFilterAll.setAttribute('aria-pressed', String(active));
    }
    if (this.elements.btnFilterShout) {
      const active = this.filterMode === 'shout';
      this.elements.btnFilterShout.className = active ? activeCls : inactiveCls;
      this.elements.btnFilterShout.setAttribute('aria-pressed', String(active));
    }
  }

  renderSyncStatus() {
    const el = this.elements.syncStatus;
    if (!el) return;

    if (this.syncMode === 'cloud') {
      el.className = 'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#22C55E]/12 text-[#22C55E] border border-[#22C55E]/35';
      el.replaceChildren(
        createSafeElement('span', { class: 'w-1.5 h-1.5 rounded-full bg-[#22C55E]' }),
        document.createTextNode('雲端即時同步中')
      );
    } else {
      el.className = 'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#1C1F24] text-[#A4ABB8] border border-[#303642]';
      el.replaceChildren(
        createSafeElement('span', { class: 'w-1.5 h-1.5 rounded-full bg-[#F59E0B]' }),
        document.createTextNode('本機 1 小時快取模式')
      );
    }
  }

  renderHistoryBanner() {
    const banner = this.elements.historyBanner;
    const textEl = this.elements.historyBannerText;
    if (!banner || !textEl) return;

    if (this.historyBannerCount > 0 && !this.historyBannerDismissed) {
      textEl.textContent = `已載入過去 1 小時隊伍紀錄（${this.historyBannerCount} 則），方便剛加入的跑友掌握先前狀況`;
      banner.classList.remove('hidden');
    } else {
      banner.classList.add('hidden');
    }
  }

  formatClockTime(ts) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  formatRelativeTime(ts, now = Date.now()) {
    const diffSec = Math.max(0, Math.floor((now - ts) / 1000));
    if (diffSec < 60) return '剛剛';
    const diffMin = Math.floor(diffSec / 60);
    return `${diffMin} 分鐘前`;
  }

  /**
   * 渲染過去 1 小時內的訊息列表（100% 安全 DOM）
   */
  renderMessages(scrollToBottom = false) {
    const listEl = this.elements.messagesList;
    if (!listEl) return;

    const now = Date.now();
    const validAll = Array.from(this.messagesMap.values())
      .filter((m) => this.isWithinOneHour(m, now))
      .sort((a, b) => this.getMessageTimestamp(a) - this.getMessageTimestamp(b));

    if (this.elements.msgCount) {
      this.elements.msgCount.textContent = `${validAll.length} 則`;
    }

    const filtered = this.filterMode === 'shout'
      ? validAll.filter((m) => m.type === 'shout')
      : validAll;

    if (filtered.length === 0) {
      const emptyTitle = this.filterMode === 'shout'
        ? '過去 1 小時內尚無喊話動態'
        : '過去 1 小時內尚無隊伍訊息';
      const emptyDesc = this.filterMode === 'shout'
        ? '跑友於地圖發送快捷或自訂喊話時，將同步留存於此 1 小時供後進隊友查看。'
        : '發送第一則訊息或點擊下方快捷回覆，接下來 1 小時內加入的跑友皆可看見先前情況。';

      listEl.replaceChildren(
        createSafeElement('div', { class: 'flex flex-col items-center justify-center text-center py-12 px-4 gap-2' }, [
          createSvgIcon('ic-message-square', 'w-8 h-8 text-[#707887]'),
          createSafeElement('p', { class: 'text-sm font-bold text-[#F5F6F8]' }, emptyTitle),
          createSafeElement('p', { class: 'text-xs text-[#707887] max-w-xs leading-relaxed' }, emptyDesc)
        ])
      );
      return;
    }

    listEl.replaceChildren(
      ...filtered.map((msg) => {
        const isSelf = this.isSelfMessage(msg);
        const isShout = msg.type === 'shout';
        const ts = this.getMessageTimestamp(msg);
        const safeColor = sanitizeColor(msg.senderColor, '#FF5E1A');

        const shoutSeverity = isShout ? this.resolveShoutType(msg.shoutType, msg.text) : null;
        let shoutBadge = null;
        if (isShout) {
          if (shoutSeverity === 'sos') {
            shoutBadge = createSafeElement(
              'span',
              { class: 'inline-flex items-center gap-1 bg-[#DC2626] text-[#FFFFFF] text-[10px] font-extrabold px-1.5 py-0.5 rounded-[4px]' },
              [createSvgIcon('ic-sos', 'w-2.5 h-2.5'), document.createTextNode('緊急求助')]
            );
          } else if (shoutSeverity === 'warning') {
            shoutBadge = createSafeElement(
              'span',
              { class: 'inline-flex items-center gap-1 bg-[#F59E0B] text-[#0B0C0E] text-[10px] font-extrabold px-1.5 py-0.5 rounded-[4px]' },
              [createSvgIcon('ic-alert-triangle', 'w-2.5 h-2.5'), document.createTextNode('路況警示')]
            );
          } else {
            shoutBadge = createSafeElement(
              'span',
              { class: 'inline-flex items-center gap-1 bg-[#FF5E1A] text-[#0B0C0E] text-[10px] font-extrabold px-1.5 py-0.5 rounded-[4px]' },
              [createSvgIcon('ic-megaphone', 'w-2.5 h-2.5'), document.createTextNode('喊話')]
            );
          }
        }

        const headerChildren = [
          createSafeElement('span', {
            class: 'w-2 h-2 rounded-full flex-shrink-0',
            style: { backgroundColor: safeColor }
          }),
          createSafeElement('span', { class: 'text-[11px] font-bold text-[#E2E6ED] truncate max-w-[150px]' }, msg.senderName),
          isSelf
            ? createSafeElement('span', { class: 'text-[10px] text-[#8B94A5]' }, '(我)')
            : null,
          shoutBadge
        ].filter(Boolean);

        const edgeSide = isSelf ? 'border-r-[3px]' : 'border-l-[3px]';
        const baseBg = isSelf ? 'bg-[#1C1F24]' : 'bg-[#181B20]';
        let borderAccent = isSelf ? 'border-[#FF5E1A]/40' : 'border-[#262A32]';
        if (isShout) {
          if (shoutSeverity === 'sos') {
            borderAccent = `border-[#EF4444]/65 ${edgeSide} ${isSelf ? 'border-r-[#EF4444]' : 'border-l-[#EF4444]'}`;
          } else if (shoutSeverity === 'warning') {
            borderAccent = `border-[#F59E0B]/60 ${edgeSide} ${isSelf ? 'border-r-[#F59E0B]' : 'border-l-[#F59E0B]'}`;
          } else {
            borderAccent = `border-[#FF5E1A]/60 ${edgeSide} ${isSelf ? 'border-r-[#FF5E1A]' : 'border-l-[#FF5E1A]'}`;
          }
        }

        const bubbleClass = `max-w-[85%] sm:max-w-[75%] rounded-[12px] px-3.5 py-2.5 ${baseBg} border ${borderAccent} space-y-1.5`;

        return createSafeElement(
          'div',
          {
            class: `flex flex-col ${isSelf ? 'items-end' : 'items-start'}`,
            'data-chat-msg-id': msg.id,
            'data-chat-msg-type': msg.type,
            'data-shout-severity': shoutSeverity || ''
          },
          [
            createSafeElement('div', { class: bubbleClass }, [
              createSafeElement('div', { class: 'flex items-center gap-1.5 flex-wrap' }, headerChildren),
              createSafeElement('p', { class: 'text-sm text-[#F5F6F8] leading-relaxed whitespace-pre-wrap break-words select-text' }, msg.text),
              createSafeElement('div', { class: 'flex items-center justify-end gap-1.5 telemetry-num text-[10px] text-[#8B94A5]' }, [
                createSafeElement('span', {}, this.formatClockTime(ts)),
                createSafeElement('span', {}, '·'),
                createSafeElement('span', {}, this.formatRelativeTime(ts, now))
              ])
            ])
          ]
        );
      })
    );

    if (scrollToBottom) {
      requestAnimationFrame(() => {
        listEl.scrollTop = listEl.scrollHeight;
      });
    }
  }
}

export const chatController = new ChatController();
