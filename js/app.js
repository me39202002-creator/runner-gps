/**
 * @file app.js
 * @description 主協調控制器 (App Orchestrator)
 * 負責串接各層：
 * Geolocation -> App -> Firebase RTDB -> MapRenderer & UIController
 * 完美支援深藍運動科技風，包括 QR Code 分享、虛擬隊友切換、螢幕常亮與口袋防誤觸黑屏。
 */

import { getAppConfig, saveCustomConfig } from './config.js';
import {
  validateAndSanitizeRoomId,
  generateSafeRoomId,
  generateRandomRoomCode,
  generateSafeRunnerId,
  sanitizeRunnerName,
  sanitizeRoomName,
  sanitizeRoomPassword,
  sanitizeColor,
  getSafeURLParam
} from './security.js';
import { firebaseService } from './services/firebase-service.js';
import { geolocationService } from './services/geolocation-service.js';
import { backgroundTrackingService } from './services/background-tracking-service.js';
import { batteryService } from './services/battery-service.js';
import { speechService } from './services/speech-service.js';
import { mapRenderer } from './components/map-renderer.js';
import { uiController } from './components/ui-controller.js';
import { chatController } from './components/chat-controller.js';

class App {
  constructor() {
    this.config = getAppConfig();
    this.roomId = localStorage.getItem('runner_gps_room_id') || generateRandomRoomCode();
    this.roomName = localStorage.getItem('runner_gps_room_name') || '跑友即時小隊';
    this.roomPassword = null;
    this.hasRoomPassword = false;
    this.selfRunner = null;
    this.captainId = null;
    this.isTracking = false;
    this.latestSelfCoords = null;
    this.cachedRunners = new Map();
    this.heartbeatTimer = null;
    this.offlineSweepTimer = null;
    this.lastProcessedShouts = new Map(); // 追蹤各跑友最後處理之喊話時間
    this.shoutTargetRunnerId = null;       // 當前指定喊話目標跑友 (null 為全隊)
    this.shoutTargetRunnerName = null;     // 當前指定喊話目標暱稱
    this.draftNicknameProfile = null;      // 暱稱彈窗草稿，取消不污染個人資料
    this.draftSettingsProfile = null;      // 設定彈窗草稿，取消不污染個人資料
    this.mockDataCache = null;             // mock_squad_data.json 快取
    this.isDemoMode = false;               // 模擬小隊/邊界驗證模式狀態
    this.currentDemoScenario = null;       // 'multiRunner' | 'soloBoundary'
    this.demoAsTeammate = false;           // 模擬模式是否以隊友身分檢視
  }

  async init() {
    console.log('[App] 正在啟動跑友即時地圖...');
    uiController.init();
    this.bindEvents();
    chatController.init({
      onBackToMap: () => this.switchView('map'),
      onNotify: (msg, type) => uiController.showToast(msg, type)
    });

    // 初始化電量服務與地圖快捷喊話
    batteryService.init().then(() => {
      if (this.selfRunner && !this.isDemoMode) {
        this.selfRunner.battery = batteryService.level;
        uiController.updateSelfStrip(this.selfRunner);
      }
    });

    mapRenderer.setOnQuickShout((text, type, targetId) => {
      speechService.primeAudio();
      this.handleSendShout(text, type, targetId);
    });

    // 檢查 URL 房間參數與可能帶入之密碼
    const urlRoom = getSafeURLParam('room');
    const safeUrlRoom = validateAndSanitizeRoomId(urlRoom);
    if (safeUrlRoom) {
      this.roomId = safeUrlRoom;
      localStorage.setItem('runner_gps_room_id', this.roomId);
    } else {
      const savedRoomId = localStorage.getItem('runner_gps_room_id');
      if (savedRoomId && validateAndSanitizeRoomId(savedRoomId)) {
        this.roomId = savedRoomId;
      } else {
        this.roomId = generateRandomRoomCode();
        localStorage.setItem('runner_gps_room_id', this.roomId);
      }
    }

    const urlPwd = getSafeURLParam('pwd');
    if (urlPwd) {
      this.roomPassword = sanitizeRoomPassword(urlPwd);
    }

    // 檢查是否曾經主動退出小隊或被移出
    const hasJoinedStatus = localStorage.getItem('runner_gps_has_joined');
    const needExplicitJoin = hasJoinedStatus === 'false';

    const savedRoomName = localStorage.getItem('runner_gps_room_name');
    if (savedRoomName) {
      this.roomName = savedRoomName;
    }

    this.loadSavedProfile(!!safeUrlRoom && safeUrlRoom !== 'RUN-888');

    // 檢查是否剛完成清除快取並重整，顯示保留個人暱稱確認 Toast
    try {
      if (sessionStorage.getItem('runner_gps_just_cleared_cache') === '1') {
        sessionStorage.removeItem('runner_gps_just_cleared_cache');
        setTimeout(() => {
          uiController.showToast(`快取已清除，已保留個人暱稱「${this.selfRunner.name}」`, 'success');
        }, 250);
      }
    } catch (e) {
      // ignore storage errors
    }

    uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
    uiController.setSelfRunnerId(this.selfRunner.id);
    mapRenderer.setSelfRunnerId(this.selfRunner.id);
    chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);

    // 支援 URL 參數直接進入模擬驗證場景 (?demo=squad | solo | teammate | protected)
    const demoParam = (getSafeURLParam('demo') || '').toLowerCase();
    if (['squad', 'solo', 'teammate', 'protected'].includes(demoParam)) {
      await this.initMapOnlySafely();
      if (demoParam === 'solo') {
        await this.applyDemoScenario('soloBoundary', { asTeammate: false });
      } else if (demoParam === 'teammate') {
        await this.applyDemoScenario('multiRunner', { asTeammate: true });
      } else if (demoParam === 'protected') {
        await this.applyDemoScenario('multiRunner', { asTeammate: false });
        await this.openDemoProtectedRoom();
      } else {
        await this.applyDemoScenario('multiRunner', { asTeammate: false });
      }
      return;
    }

    // 若使用者曾退出或被踢出，開啟設定彈窗供確認新小隊設定
    if (needExplicitJoin) {
      this.draftSettingsProfile = {
        avatar: this.selfRunner.avatar,
        color: this.selfRunner.color
      };
      uiController.openCaptainSettingsModal(this.roomName, this.roomId, this.roomPassword, this.selfRunner, true);
      uiController.showToast(`已為您生成新代碼 [${this.roomId}]，暱稱「${this.selfRunner.name}」已直接套用！`, 'info');
    }
    await this.startServices();
  }

  /**
   * 僅初始化地圖（供模擬場景使用，不連線 Firebase 也不啟動自動覆蓋）
   */
  async initMapOnlySafely() {
    try {
      await mapRenderer.loadGoogleMaps(this.config.googleMapsApiKey);
      mapRenderer.initMap('map', this.config.mapDefaults);
    } catch (err) {
      console.warn('[App] 模擬模式地圖初始化降級:', err?.message || err);
    }
  }

  /**
   * 統一刷新排行榜（確保 focus / kick / shout / captainId 參數永不遺漏）
   */
  refreshLeaderboardUI() {
    uiController.refreshDashboard(
      (id, r) => this.handleFocusRunner(id, r),
      (id, r) => this.handleKickRunner(id, r),
      !!this.selfRunner?.isCaptain,
      this.captainId,
      (id, r) => this.openShoutForRunner(id, r)
    );
  }

  /**
   * 安全複製文字至剪貼簿（含不支援 Clipboard API 或無權限之降級備援）
   */
  async copyTextSafe(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {
      // fallback below
    }
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.setAttribute('readonly', 'readonly');
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      textarea.style.left = '-9999px';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return !!ok;
    } catch (e) {
      return false;
    }
  }

  /**
   * 載入個人資料：優先直接套用上次儲存的專屬個人暱稱
   */
  loadSavedProfile(isInvitedTeammate = false) {
    try {
      const saved = localStorage.getItem('runner_gps_user_profile');
      const savedNickname = localStorage.getItem('runner_gps_saved_nickname');
      const savedAvatar = localStorage.getItem('runner_gps_saved_avatar');
      const savedColor = localStorage.getItem('runner_gps_saved_color');

      if (saved) {
        const parsed = JSON.parse(saved);
        // 優先套用特別持久化之個人暱稱
        const resolvedName = savedNickname || parsed.name || (isInvitedTeammate ? '熱血隊友' : '熱血跑友');
        this.selfRunner = {
          id: parsed.id || generateSafeRunnerId(),
          name: sanitizeRunnerName(resolvedName, '熱血跑友'),
          avatar: savedAvatar || parsed.avatar || (isInvitedTeammate ? '🏃‍♀️' : '🏃‍♂️'),
          color: sanitizeColor(savedColor || parsed.color, '#FF5E1A'),
          isCaptain: false // 隊長由房間入隊順序判定，先加入者為唯一隊長
        };
      } else {
        const defaultName = savedNickname || (isInvitedTeammate ? '熱血隊友' : '熱血跑友');
        this.selfRunner = {
          id: generateSafeRunnerId(),
          name: sanitizeRunnerName(defaultName, '熱血跑友'),
          avatar: savedAvatar || (isInvitedTeammate ? '🏃‍♀️' : '🏃‍♂️'),
          color: sanitizeColor(savedColor, '#FF5E1A'),
          isCaptain: false
        };
        // 只有在從未設定過專屬暱稱且是第一次透過分享連結加入的隊友，才提示設定暱稱
        if (isInvitedTeammate && !savedNickname) {
          setTimeout(() => {
            uiController.openNicknameModal(this.selfRunner.name, this.selfRunner.avatar, this.selfRunner.color);
          }, 800);
        }
      }
    } catch (e) {
      const savedNickname = localStorage.getItem('runner_gps_saved_nickname');
      this.selfRunner = {
        id: generateSafeRunnerId(),
        name: sanitizeRunnerName(savedNickname || (isInvitedTeammate ? '熱血隊友' : '熱血跑友'), '熱血跑友'),
        avatar: '🏃‍♂️',
        color: '#FF5E1A',
        isCaptain: false
      };
    }
  }

  /**
   * 切換頂部視圖（即時地圖 / 聊天室），不卸載地圖與背景定位服務
   * @param {'map'|'chat'} view
   */
  switchView(view) {
    uiController.setActiveView(view);
    chatController.setChatActive(view === 'chat');
    if (view === 'map') {
      requestAnimationFrame(() => {
        mapRenderer.triggerResize();
      });
    }
  }

  /**
   * 儲存個人資料並永久持久化專屬暱稱，下次開啟或加入新小隊皆直接套用
   */
  saveProfile() {
    try {
      localStorage.setItem('runner_gps_user_profile', JSON.stringify(this.selfRunner));
      if (this.selfRunner && this.selfRunner.name) {
        localStorage.setItem('runner_gps_saved_nickname', this.selfRunner.name);
      }
      if (this.selfRunner && this.selfRunner.avatar) {
        localStorage.setItem('runner_gps_saved_avatar', this.selfRunner.avatar);
      }
      if (this.selfRunner && this.selfRunner.color) {
        localStorage.setItem('runner_gps_saved_color', this.selfRunner.color);
      }
    } catch (e) {
      console.warn('[App] 儲存失敗', e);
    }
  }

  bindEvents() {
    const el = uiController.elements;
    const avatarActiveCls = ['border-[#FF5E1A]', 'bg-[#FF5E1A]/15'];
    const colorActiveCls = ['ring-2', 'ring-offset-2', 'ring-offset-[#141619]', 'ring-[#FF5E1A]'];

    // 頂部模式分段切換器（即時地圖 / 聊天室）與地圖聊天室直達按鈕
    if (el.navTabMap) {
      el.navTabMap.addEventListener('click', () => this.switchView('map'));
    }
    if (el.navTabChat) {
      el.navTabChat.addEventListener('click', () => this.switchView('chat'));
    }
    if (el.navTabMapMobile) {
      el.navTabMapMobile.addEventListener('click', () => this.switchView('map'));
    }
    if (el.navTabChatMobile) {
      el.navTabChatMobile.addEventListener('click', () => this.switchView('chat'));
    }
    if (el.btnOpenChatTab) {
      el.btnOpenChatTab.addEventListener('click', () => this.switchView('chat'));
    }

    // 頭像與色彩選取
    if (el.avatarSelector) {
      el.avatarSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('.avatar-opt');
        if (!btn) return;
        el.avatarSelector.querySelectorAll('.avatar-opt').forEach((b) => {
          b.classList.remove(...avatarActiveCls);
          b.classList.add('border-transparent');
        });
        btn.classList.add(...avatarActiveCls);
        btn.classList.remove('border-transparent');
        this.selfRunner.avatar = btn.dataset.avatar || '🏃‍♂️';
      });
    }

    if (el.colorSelector) {
      el.colorSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('.color-opt');
        if (!btn) return;
        el.colorSelector.querySelectorAll('.color-opt').forEach((b) => {
          b.classList.remove(...colorActiveCls);
        });
        btn.classList.add(...colorActiveCls);
        this.selfRunner.color = sanitizeColor(btn.dataset.color, '#FF5E1A');
      });
    }

    // 確認加入小隊
    if (el.btnConfirmJoin) {
      el.btnConfirmJoin.addEventListener('click', () => this.handleConfirmJoin());
    }

    // 自訂跑友暱稱彈窗開關與選擇（採用草稿隔離，未按儲存不污染個人資料）
    const openNicknameWithDraft = () => {
      this.draftNicknameProfile = {
        avatar: this.selfRunner.avatar,
        color: this.selfRunner.color
      };
      uiController.openNicknameModal(this.selfRunner.name, this.selfRunner.avatar, this.selfRunner.color);
    };

    if (el.btnEditMyNickname) {
      el.btnEditMyNickname.addEventListener('click', openNicknameWithDraft);
    }
    if (el.btnCloseNicknameModal) {
      el.btnCloseNicknameModal.addEventListener('click', () => {
        this.draftNicknameProfile = null;
        uiController.closeNicknameModal();
      });
    }

    // 暱稱彈窗內選頭像（僅寫入草稿）
    if (el.nicknameAvatarSelector) {
      el.nicknameAvatarSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('.avatar-opt');
        if (!btn) return;
        el.nicknameAvatarSelector.querySelectorAll('.avatar-opt').forEach((b) => {
          b.classList.remove(...avatarActiveCls);
          b.classList.add('border-transparent');
        });
        btn.classList.add(...avatarActiveCls);
        btn.classList.remove('border-transparent');
        if (!this.draftNicknameProfile) {
          this.draftNicknameProfile = { avatar: this.selfRunner.avatar, color: this.selfRunner.color };
        }
        this.draftNicknameProfile.avatar = btn.dataset.avatar || '🏃‍♂️';
      });
    }

    // 暱稱彈窗內選顏色（僅寫入草稿）
    if (el.nicknameColorSelector) {
      el.nicknameColorSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('.color-opt');
        if (!btn) return;
        el.nicknameColorSelector.querySelectorAll('.color-opt').forEach((b) => {
          b.classList.remove(...colorActiveCls);
        });
        btn.classList.add(...colorActiveCls);
        if (!this.draftNicknameProfile) {
          this.draftNicknameProfile = { avatar: this.selfRunner.avatar, color: this.selfRunner.color };
        }
        this.draftNicknameProfile.color = sanitizeColor(btn.dataset.color, '#FF5E1A');
      });
    }

    // 儲存自訂暱稱
    if (el.btnSaveNickname) {
      el.btnSaveNickname.addEventListener('click', () => this.handleSaveCustomNickname());
    }

    // 行動端快捷按鈕綁定
    if (el.btnTopInviteMobile) {
      el.btnTopInviteMobile.addEventListener('click', () => this.showInviteModal());
    }
    if (el.btnToggleWakelockMobile) {
      el.btnToggleWakelockMobile.addEventListener('click', () => uiController.toggleWakeLock());
    }
    if (el.btnPocketModeMobile) {
      el.btnPocketModeMobile.addEventListener('click', () => uiController.togglePocketMode(true));
    }


    // 邀請彈窗 (頂部鈕與大按鈕)
    if (el.btnTopInvite) {
      el.btnTopInvite.addEventListener('click', () => this.showInviteModal());
    }
    if (el.btnInviteModal) {
      el.btnInviteModal.addEventListener('click', () => this.showInviteModal());
    }
    if (el.btnCloseInvite) {
      el.btnCloseInvite.addEventListener('click', () => uiController.closeInviteModal());
    }
    if (el.btnCopyInviteLink) {
      el.btnCopyInviteLink.addEventListener('click', () => this.copyInviteUrl());
    }

    // 複製房間號碼（安全剪貼簿備援）
    if (el.btnCopyRoom) {
      el.btnCopyRoom.addEventListener('click', async () => {
        const ok = await this.copyTextSafe(this.roomId);
        if (ok) {
          uiController.showToast(`已複製房間代碼: ${this.roomId}`, 'success');
        } else {
          uiController.showToast(`請手動複製房間代碼: ${this.roomId}`, 'info');
        }
      });
    }

    // 螢幕防休眠開關
    if (el.btnToggleWakelock) {
      el.btnToggleWakelock.addEventListener('click', () => {
        uiController.toggleWakeLock();
      });
    }

    // 點擊跑者名稱或頭像即可自訂個人暱稱與代表色 (下次直接套用)
    if (el.stripRunnerName) {
      el.stripRunnerName.style.cursor = 'pointer';
      el.stripRunnerName.title = '點擊修改個人暱稱 (儲存後下次直接套用)';
      el.stripRunnerName.addEventListener('click', openNicknameWithDraft);
    }
    if (el.stripRunnerAvatar) {
      el.stripRunnerAvatar.style.cursor = 'pointer';
      el.stripRunnerAvatar.title = '點擊修改個人頭像與暱稱';
      el.stripRunnerAvatar.addEventListener('click', openNicknameWithDraft);
    }

    // 系統與小隊綜合設定彈窗
    const openSettingsModal = (focusField = null) => {
      this.draftSettingsProfile = {
        avatar: this.selfRunner.avatar,
        color: this.selfRunner.color
      };
      uiController.openCaptainSettingsModal(
        this.roomName,
        this.roomId,
        this.roomPassword,
        this.selfRunner,
        this.selfRunner.isCaptain
      );

      if (this.selfRunner.isCaptain) {
        if (focusField === 'teamName') {
          setTimeout(() => {
            if (el.inputCaptainTeamName) {
              el.inputCaptainTeamName.focus();
              el.inputCaptainTeamName.select();
            }
          }, 100);
        } else if (focusField === 'teamCode') {
          setTimeout(() => {
            if (el.inputCaptainTeamCode) {
              el.inputCaptainTeamCode.focus();
              el.inputCaptainTeamCode.select();
            }
          }, 100);
        }
      } else {
        // 隊員開啟設定彈窗時，自動定位並聚焦至個人跑友名片暱稱輸入框
        setTimeout(() => {
          if (el.settingsRunnerName) {
            el.settingsRunnerName.focus();
            el.settingsRunnerName.select();
          }
        }, 100);
      }
    };

    if (el.btnOpenCaptainSettings) {
      el.btnOpenCaptainSettings.addEventListener('click', () => openSettingsModal());
    }
    if (el.btnTopSettings) {
      el.btnTopSettings.addEventListener('click', () => openSettingsModal());
    }
    if (el.btnTopSettingsMobile) {
      el.btnTopSettingsMobile.addEventListener('click', () => openSettingsModal());
    }
    if (el.btnCloseCaptainSettings) {
      el.btnCloseCaptainSettings.addEventListener('click', () => {
        this.draftSettingsProfile = null;
        uiController.closeCaptainSettingsModal();
      });
    }
    if (el.btnCaptainClearPwd) {
      el.btnCaptainClearPwd.addEventListener('click', () => {
        if (el.inputCaptainTeamPwd) el.inputCaptainTeamPwd.value = '';
        uiController.showToast('已清空密碼，儲存後將成為公開免密碼小隊', 'info');
      });
    }
    if (el.btnSaveCaptainSettings) {
      el.btnSaveCaptainSettings.addEventListener('click', () => this.handleSaveCaptainSettings());
    }

    // 設定彈窗內的個人暱稱與頭像儲存
    if (el.btnSettingsSaveProfile) {
      el.btnSettingsSaveProfile.addEventListener('click', () => this.handleSaveSettingsRunnerProfile());
    }

    // 設定彈窗內的頭像與代表色點擊（僅寫入草稿）
    if (el.settingsAvatarSelector) {
      el.settingsAvatarSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('.avatar-opt');
        if (!btn) return;
        el.settingsAvatarSelector.querySelectorAll('.avatar-opt').forEach((b) => {
          b.classList.remove(...avatarActiveCls);
          b.classList.add('border-transparent');
        });
        btn.classList.add(...avatarActiveCls);
        btn.classList.remove('border-transparent');
        if (!this.draftSettingsProfile) {
          this.draftSettingsProfile = { avatar: this.selfRunner.avatar, color: this.selfRunner.color };
        }
        this.draftSettingsProfile.avatar = btn.dataset.avatar || '🏃‍♂️';
      });
    }
    if (el.settingsColorSelector) {
      el.settingsColorSelector.addEventListener('click', (e) => {
        const btn = e.target.closest('.color-opt');
        if (!btn) return;
        el.settingsColorSelector.querySelectorAll('.color-opt').forEach((b) => {
          b.classList.remove(...colorActiveCls);
        });
        btn.classList.add(...colorActiveCls);
        if (!this.draftSettingsProfile) {
          this.draftSettingsProfile = { avatar: this.selfRunner.avatar, color: this.selfRunner.color };
        }
        this.draftSettingsProfile.color = sanitizeColor(btn.dataset.color, '#FF5E1A');
      });
    }

    // 模擬測試與離線展示快速入口（讀取 mock_squad_data.json）
    if (el.btnDemoLoadSquad) {
      el.btnDemoLoadSquad.addEventListener('click', () => {
        this.applyDemoScenario('multiRunner', { asTeammate: false });
      });
    }
    if (el.btnDemoLoadSolo) {
      el.btnDemoLoadSolo.addEventListener('click', () => {
        this.applyDemoScenario('soloBoundary', { asTeammate: false });
      });
    }
    if (el.btnDemoTestProtected) {
      el.btnDemoTestProtected.addEventListener('click', () => {
        uiController.closeCaptainSettingsModal();
        this.openDemoProtectedRoom();
      });
    }
    if (el.btnDemoToggleRole) {
      el.btnDemoToggleRole.addEventListener('click', () => {
        this.toggleDemoRole();
      });
    }

    // 清除快取檔案與 Cookie (用戶強烈要求)
    if (el.btnClearAppCache) {
      el.btnClearAppCache.addEventListener('click', () => this.clearAppCacheAndCookies());
    }

    // 設定彈窗內的關屏背景定位開關 (綠色開啟 / 紅色關閉)
    if (el.btnSettingsToggleWakelock) {
      el.btnSettingsToggleWakelock.addEventListener('click', () => {
        uiController.toggleWakeLock();
      });
    }

    // 點擊主畫面小隊名稱或頂部標籤，直接開啟設定彈窗並聚焦
    const dashTitleBtn = document.getElementById('dash-team-title-btn');
    if (dashTitleBtn) {
      dashTitleBtn.addEventListener('click', () => openSettingsModal('teamName'));
    }
    const headerRoomPill = document.getElementById('btn-header-room-pill');
    if (headerRoomPill) {
      headerRoomPill.addEventListener('click', () => openSettingsModal('teamName'));
    }

    // 說明按鈕
    const btnHelp = document.getElementById('btn-help');
    if (btnHelp) {
      btnHelp.addEventListener('click', () => {
        uiController.showToast('點擊「邀請跑友」取得 QR Code；切換「聊天室」可查看過去 1 小時隊伍動態與快捷回覆。', 'info');
      });
    }

    // 口袋黑屏模式開關（同時支援行動端雙點解鎖、單擊微提示與桌機 dblclick）
    if (el.btnPocketMode) {
      el.btnPocketMode.addEventListener('click', () => {
        uiController.togglePocketMode(true);
      });
    }
    if (el.pocketBlackScreen) {
      let lastPocketTapAt = 0;
      let justUnlockedAt = 0;

      const handlePocketUnlock = () => {
        const now = Date.now();
        if (now - justUnlockedAt < 450) return;
        justUnlockedAt = now;
        lastPocketTapAt = 0;
        uiController.togglePocketMode(false);
      };

      el.pocketBlackScreen.addEventListener('dblclick', (e) => {
        e.preventDefault();
        handlePocketUnlock();
      });

      el.pocketBlackScreen.addEventListener('pointerup', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const now = Date.now();
        if (now - lastPocketTapAt > 0 && now - lastPocketTapAt <= 420) {
          e.preventDefault();
          handlePocketUnlock();
        } else {
          lastPocketTapAt = now;
          uiController.triggerPocketSingleTapHint();
        }
      });
    }

    // 市區 / 衛星 地圖模式切換
    if (el.btnMapRoadmap && el.btnMapSatellite) {
      el.btnMapRoadmap.addEventListener('click', () => {
        mapRenderer.setMapType('roadmap');
        uiController.setMapTypeUI('roadmap');
        uiController.showToast('已切換為「市區地圖」模式', 'info');
      });
      el.btnMapSatellite.addEventListener('click', () => {
        mapRenderer.setMapType('satellite');
        uiController.setMapTypeUI('satellite');
        uiController.showToast('已切換為「衛星影像」模式', 'info');
      });
    }

    // 排行榜 3 維度排序切換（里程 / 配速 / 時速）
    [el.btnSortDistance, el.btnSortPace, el.btnSortSpeed].forEach((btn) => {
      if (!btn) return;
      btn.addEventListener('click', () => {
        const mode = btn.dataset.sort;
        if (!mode) return;
        uiController.setSortMode(mode);
        const labelMap = { distance: '里程排序', pace: '配速排序（最快優先）', speed: '時速排序（最高優先）' };
        uiController.showToast(`排行榜已切換為${labelMap[mode] || '預設排序'}`, 'info');
      });
    });

    // 視野按鈕
    if (el.btnRecenterSelf) {
      el.btnRecenterSelf.addEventListener('click', () => {
        this.switchView('map');
        const selfCached = this.cachedRunners.get(this.selfRunner?.id);
        const lat = Number.isFinite(this.latestSelfCoords?.lat) ? this.latestSelfCoords.lat : selfCached?.lat;
        const lng = Number.isFinite(this.latestSelfCoords?.lng) ? this.latestSelfCoords.lng : selfCached?.lng;
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          uiController.setFocusedRunner(this.selfRunner.id);
          mapRenderer.panTo(lat, lng, 17);
          uiController.showToast('已將地圖置中於您的即時位置', 'info');
        } else {
          uiController.showToast('尚未獲取定位座標，正在連線 GPS...', 'warning');
        }
      });
    }

    if (el.btnFitAll) {
      el.btnFitAll.addEventListener('click', () => {
        this.switchView('map');
        uiController.setFocusedRunner(null);
        const fitRes = mapRenderer.fitAllRunners();
        const validCount = fitRes.count > 0
          ? fitRes.count
          : Array.from(this.cachedRunners.values()).filter((r) => Number.isFinite(r?.lat) && Number.isFinite(r?.lng)).length;

        if (validCount === 0) {
          uiController.showToast('尚無可顯示的跑友座標', 'warning');
        } else if (validCount === 1) {
          uiController.showToast('目前僅 1 位跑友在線，已置中顯示', 'info');
        } else {
          uiController.showToast(`已調整為全隊視野（共 ${validCount} 位跑友）`, 'info');
        }
      });
    }

    // 跑友一鍵快捷語音/泡泡喊話按鈕
    if (el.btnQuickShout) {
      el.btnQuickShout.addEventListener('click', () => {
        speechService.primeAudio();
        this.shoutTargetRunnerId = null;
        this.shoutTargetRunnerName = null;
        uiController.openQuickShoutModal(null, () => {
          this.shoutTargetRunnerId = null;
          this.shoutTargetRunnerName = null;
        });
      });
    }

    if (el.btnCloseQuickShout) {
      el.btnCloseQuickShout.addEventListener('click', () => {
        uiController.closeQuickShoutModal();
      });
    }

    const handleToggleTts = () => {
      speechService.primeAudio();
      const enabled = speechService.setTtsEnabled();
      uiController.updateTtsUI(enabled);
      uiController.showToast(enabled ? '已開啟隊友語音自動朗讀' : '已關閉語音朗讀 (靜音)', 'info');
    };

    if (el.btnToggleTts) {
      el.btnToggleTts.addEventListener('click', handleToggleTts);
    }
    if (el.btnChatToggleTts) {
      el.btnChatToggleTts.addEventListener('click', handleToggleTts);
    }

    // 試聽語音與鈴聲按鈕
    const btnTestSpeech = document.getElementById('btn-test-speech');
    if (btnTestSpeech) {
      btnTestSpeech.addEventListener('click', () => {
        speechService.primeAudio();
        if (!speechService.isTtsEnabled) {
          speechService.playChime();
          uiController.showToast('目前為靜音狀態，僅播放叮咚提示音（開啟自動語音可朗讀內容）', 'info');
        } else {
          speechService.speak('語音廣播測試，大家加油！', '跑友小隊');
          uiController.showToast('正在試聽叮咚提示鈴聲與語音朗讀...', 'info');
        }
      });
    }

    // 快捷跑步片語大按鈕
    document.querySelectorAll('.btn-shout-option').forEach((btn) => {
      btn.addEventListener('click', () => {
        speechService.primeAudio();
        const rawText = btn.dataset.shout;
        const type = btn.dataset.type || 'cheer';
        const finalText = this.shoutTargetRunnerName ? `@${this.shoutTargetRunnerName} ${rawText}` : rawText;
        this.handleSendShout(finalText, type, this.shoutTargetRunnerId);
        uiController.closeQuickShoutModal();
      });
    });

    // 自訂喊話字數計數與發送
    if (el.inputCustomShout) {
      el.inputCustomShout.addEventListener('input', () => {
        uiController.updateCustomShoutCharCount();
      });
    }

    if (el.btnSendCustomShout && el.inputCustomShout) {
      const sendCustom = () => {
        speechService.primeAudio();
        const text = el.inputCustomShout.value.trim().slice(0, 50);
        if (text) {
          const finalText = this.shoutTargetRunnerName ? `@${this.shoutTargetRunnerName} ${text}` : text;
          this.handleSendShout(finalText, 'custom', this.shoutTargetRunnerId);
          uiController.closeQuickShoutModal();
        } else {
          uiController.triggerInputError(el.inputCustomShout);
          el.inputCustomShout.focus();
          uiController.showToast('請輸入喊話內容', 'warning');
        }
      };

      el.btnSendCustomShout.addEventListener('click', sendCustom);
      el.inputCustomShout.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          sendCustom();
        }
      });
    }

    // 監聽螢幕點亮或重新回到網頁 (Visibility Change) 即刻恢復在線並補發 GPS
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !this.isDemoMode) {
        console.log('[App] 螢幕重新點亮/回到前台，立即補發在線心跳與 GPS 定位');
        firebaseService.sendHeartbeat();
        if (this.latestSelfCoords) {
          this.handleLocationUpdate(this.latestSelfCoords);
        }
        if ('geolocation' in navigator) {
          navigator.geolocation.getCurrentPosition(
            (pos) => geolocationService.ingestPosition(pos),
            (err) => console.warn('[App] 喚醒 GPS 補發警告:', err),
            { enableHighAccuracy: true, timeout: 5000, maximumAge: 0 }
          );
        }
      }
    });

    // 頂部小隊管理按鈕 (直接開啟隊長設定彈窗)
    if (el.btnJumpTeam) {
      el.btnJumpTeam.addEventListener('click', () => {
        openSettingsModal();
      });
    }

    // 退出小隊 (支援頂部狀態列按鈕與底部按鈕)
    const handleLeaveTeamAction = async () => {
      const teamName = this.roomName || '跑友小隊';
      const confirmed = confirm(`確定要退出小隊「${teamName}」嗎？\n退出後將停止 GPS 分享並清除地圖軌跡。`);
      if (!confirmed) return;

      uiController.showToast('正在退出小隊...', 'info');
      const prevRoomId = this.roomId;
      this.isDemoMode = false;
      this.currentDemoScenario = null;
      this.demoAsTeammate = false;
      uiController.setDemoMode(false);
      uiController.setFocusedRunner(null);

      geolocationService.stopTracking();
      backgroundTrackingService.stop();
      uiController.updateWakelockSwitchUI(false);
      try {
        await firebaseService.leaveRoom();
      } catch (e) {
        console.warn('退出房間出錯:', e);
      }

      // 產生與原房號不同的隨機小隊代碼：3 個大寫英文字母加上 3 個數字 (如 ABC-123)
      let newRandomRoom = generateRandomRoomCode();
      let attempts = 0;
      while (newRandomRoom === prevRoomId && attempts < 10) {
        newRandomRoom = generateRandomRoomCode();
        attempts += 1;
      }

      this.roomId = newRandomRoom;
      this.roomName = '跑友即時小隊';
      this.roomPassword = null;
      this.hasRoomPassword = false;
      this.captainId = null;
      this.selfRunner.isCaptain = true; // 隨機新房間的第一人自動成為隊長

      // 標記為未加入狀態並儲存新隨機代碼至本機
      localStorage.setItem('runner_gps_room_id', this.roomId);
      localStorage.setItem('runner_gps_room_name', this.roomName);
      localStorage.setItem('runner_gps_has_joined', 'false');

      // 清除本地跑友暫存與地圖標記
      this.cachedRunners.clear();
      this.latestSelfCoords = null;
      if (mapRenderer && mapRenderer.runners) {
        mapRenderer.clearAllRunners(false);
      }
      uiController.clearRunners(false);
      this.refreshLeaderboardUI();
      uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
      uiController.updateRole(this.selfRunner.isCaptain);
      chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);

      // 清除網址上的房間與密碼參數
      const cleanUrl = new URL(window.location.origin + window.location.pathname);
      window.history.replaceState({}, '', cleanUrl.toString());

      // 自動開啟小隊設定彈窗，顯示新的隨機小隊代碼供使用者確認或修改
      this.draftSettingsProfile = {
        avatar: this.selfRunner.avatar,
        color: this.selfRunner.color
      };
      uiController.openCaptainSettingsModal(this.roomName, this.roomId, this.roomPassword, this.selfRunner, true);
      uiController.showToast(`已退出小隊！新隨機小隊代碼已生成：[${this.roomId}]`, 'success');
    };

    const btnHeaderLeave = document.getElementById('btn-header-leave-team');
    if (btnHeaderLeave) {
      btnHeaderLeave.addEventListener('click', handleLeaveTeamAction);
    }
    if (el.btnLeaveTeam) {
      el.btnLeaveTeam.addEventListener('click', handleLeaveTeamAction);
    }
    if (el.btnSettingsLeaveTeam) {
      el.btnSettingsLeaveTeam.addEventListener('click', () => {
        uiController.closeCaptainSettingsModal();
        handleLeaveTeamAction();
      });
    }

    // 設定 Modal
    if (el.btnToggleSettings) {
      el.btnToggleSettings.addEventListener('click', () => {
        this.prefillSettings();
        uiController.toggleSettingsModal(true);
      });
    }
    if (el.btnCloseSettings) {
      el.btnCloseSettings.addEventListener('click', () => uiController.toggleSettingsModal(false));
    }
    if (el.btnSaveSettings) {
      el.btnSaveSettings.addEventListener('click', () => this.saveSettings());
    }
  }

  /**
   * 隊友儲存自訂暱稱與頭像（僅按儲存才套用草稿，取消不污染狀態）
   */
  async handleSaveCustomNickname() {
    const el = uiController.elements;
    const rawName = el.inputCustomNickname ? el.inputCustomNickname.value : '';
    const newName = sanitizeRunnerName(rawName, this.selfRunner.name || '熱血跑友');

    this.selfRunner.name = newName;
    if (this.draftNicknameProfile) {
      if (this.draftNicknameProfile.avatar) this.selfRunner.avatar = this.draftNicknameProfile.avatar;
      if (this.draftNicknameProfile.color) this.selfRunner.color = this.draftNicknameProfile.color;
      this.draftNicknameProfile = null;
    }

    if (!this.isDemoMode) {
      this.saveProfile();
    }
    chatController.updateSelfProfile(this.selfRunner);

    // 更新即時動態條
    uiController.updateSelfStrip(this.selfRunner);

    // 若地圖與服務已啟動，即刻同步到地圖 Marker 與排行榜
    const existingSelf = this.cachedRunners.get(this.selfRunner.id);
    if (this.latestSelfCoords || existingSelf) {
      const updatedData = {
        ...(existingSelf || {}),
        ...this.selfRunner,
        lat: this.latestSelfCoords ? this.latestSelfCoords.lat : existingSelf.lat,
        lng: this.latestSelfCoords ? this.latestSelfCoords.lng : existingSelf.lng,
        speed: this.latestSelfCoords ? this.latestSelfCoords.speed : (existingSelf?.speed || 0),
        heading: this.latestSelfCoords ? this.latestSelfCoords.heading : (existingSelf?.heading || 0),
        totalDistanceMeters: this.latestSelfCoords
          ? (this.latestSelfCoords.totalDistanceMeters || 0)
          : (existingSelf?.totalDistanceMeters || 0),
        isOnline: true,
        updatedAt: Date.now()
      };
      this.cachedRunners.set(this.selfRunner.id, updatedData);
      mapRenderer.updateRunner(this.selfRunner.id, updatedData, true);
      uiController.upsertRunner(
        this.selfRunner.id,
        updatedData,
        (id, r) => this.handleFocusRunner(id, r),
        (id, r) => this.handleKickRunner(id, r),
        this.selfRunner.isCaptain,
        this.captainId,
        (id, r) => this.openShoutForRunner(id, r)
      );
    }

    if (!this.isDemoMode) {
      try {
        await firebaseService.joinRoom(this.roomId, this.selfRunner);
      } catch (e) {
        console.warn('[App] 同步個人暱稱至雲端失敗:', e);
      }
    }

    uiController.showToast(`個人暱稱已儲存為「${this.selfRunner.name}」，下次直接套用`, 'success');
    uiController.closeNicknameModal();
  }

  /**
   * 隊長儲存小隊權限設定 (名稱、代碼、密碼) - 嚴格限制僅隊長可執行
   */
  async handleSaveCaptainSettings() {
    if (!this.selfRunner || !this.selfRunner.isCaptain) {
      uiController.showToast('只有小隊隊長有權修改小隊房間設定，隊員僅可更改個人跑友名片', 'warning');
      return;
    }

    const el = uiController.elements;
    const rawName = el.inputCaptainTeamName ? el.inputCaptainTeamName.value : '';
    const rawCode = el.inputCaptainTeamCode ? el.inputCaptainTeamCode.value : '';
    const rawPwd = el.inputCaptainTeamPwd ? el.inputCaptainTeamPwd.value : '';

    const newName = sanitizeRoomName(rawName, '跑友即時小隊');
    const newCode = validateAndSanitizeRoomId(rawCode);
    const trimmedRawPwd = String(rawPwd || '').trim();
    const newPwd = sanitizeRoomPassword(trimmedRawPwd);

    if (!newCode) {
      uiController.triggerInputError(el.inputCaptainTeamCode);
      if (el.inputCaptainTeamCode) el.inputCaptainTeamCode.focus();
      uiController.showToast('小隊代碼格式不符 (3~32位英數字)', 'error');
      return;
    }

    // 密碼防呆：若有輸入但格式不符，禁止靜默清除成公開房間
    if (trimmedRawPwd.length > 0 && !newPwd) {
      uiController.triggerInputError(el.inputCaptainTeamPwd);
      if (el.inputCaptainTeamPwd) el.inputCaptainTeamPwd.focus();
      uiController.showToast('入隊密碼須為 4–12 位英數字，或留空設為公開', 'error');
      return;
    }

    const prevRoomId = this.roomId;
    const prevRoomName = this.roomName;
    const prevRoomPwd = this.roomPassword;
    const isCodeChanged = newCode !== this.roomId;

    this.roomName = newName;
    this.roomPassword = newPwd;
    this.hasRoomPassword = !!newPwd;

    if (this.isDemoMode) {
      this.roomId = newCode;
      chatController.updateRoomName(this.roomName);
      uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
      this.refreshLeaderboardUI();
      uiController.closeCaptainSettingsModal();
      uiController.showToast(`模擬小隊設定已更新：[${this.roomName} · ${this.roomId}]`, 'success');
      return;
    }

    localStorage.setItem('runner_gps_room_name', this.roomName);
    localStorage.setItem('runner_gps_room_id', newCode);

    if (isCodeChanged) {
      // 若代碼變更，遷移至新房間
      uiController.showToast(`正在切換至新小隊房間 [${newCode}]...`, 'info');
      await firebaseService.leaveRoom();

      // 清除舊房間的隊友（地圖 Marker + 排行榜清單），只保留自己
      mapRenderer.clearAllRunners(true);
      uiController.clearRunners(true);

      this.roomId = newCode;
      const joinRes = await firebaseService.verifyAndJoinRoom(
        this.roomId,
        this.roomName,
        this.roomPassword,
        this.selfRunner
      );

      if (!joinRes.success && joinRes.reason === 'WRONG_PASSWORD') {
        uiController.closeCaptainSettingsModal();
        uiController.openPasswordModal(
          joinRes.roomName || newCode,
          async (inputPwd) => {
            this.roomPassword = sanitizeRoomPassword(inputPwd);
            const retryRes = await firebaseService.verifyAndJoinRoom(
              this.roomId,
              this.roomName,
              this.roomPassword,
              this.selfRunner
            );
            if (retryRes.success) {
              uiController.closePasswordModal();
              this.roomName = retryRes.roomName || this.roomName;
              this.hasRoomPassword = !!retryRes.hasPassword;
              if (retryRes.captainId) {
                this.captainId = retryRes.captainId;
                this.selfRunner.isCaptain = !!retryRes.isCaptain;
                this.saveProfile();
                uiController.updateRole(this.selfRunner.isCaptain);
                uiController.updateSelfStrip(this.selfRunner);
              }
              uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
              chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);
              this.subscribeRoomRunners();
              uiController.showToast(`密碼正確！已切換至 [${this.roomName}]`, 'success');
            } else {
              uiController.showPasswordError('密碼錯誤，請重新確認小隊密碼');
            }
          },
          () => {
            this.roomId = prevRoomId;
            this.roomName = prevRoomName;
            this.roomPassword = prevRoomPwd;
            this.hasRoomPassword = !!prevRoomPwd;
            uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
            uiController.showToast('已取消切換受保護小隊', 'info');
          }
        );
        return;
      }

      if (joinRes.roomName && joinRes.roomName !== '跑友即時小隊') {
        this.roomName = joinRes.roomName;
        localStorage.setItem('runner_gps_room_name', this.roomName);
      }
      if (joinRes.captainId) {
        this.captainId = joinRes.captainId;
        this.selfRunner.isCaptain = !!joinRes.isCaptain;
        this.saveProfile();
        uiController.updateRole(this.selfRunner.isCaptain);
        uiController.updateSelfStrip(this.selfRunner);
      }
      chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);
      this.subscribeRoomRunners();
    } else {
      // 僅更新目前房間設定
      await firebaseService.updateRoomMetadata(this.roomId, this.roomName, this.roomPassword);
      chatController.updateRoomName(this.roomName);
    }

    // 更新網址 Query String
    const newUrl = new URL(window.location.href);
    newUrl.searchParams.set('room', this.roomId);
    if (this.roomPassword) {
      newUrl.searchParams.set('pwd', this.roomPassword);
    } else {
      newUrl.searchParams.delete('pwd');
    }
    window.history.replaceState({}, '', newUrl.toString());

    uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
    this.refreshLeaderboardUI();
    uiController.closeCaptainSettingsModal();
    uiController.showToast(`小隊設定已更新生效：[${this.roomName} · ${this.roomId}]`, 'success');
  }

  /**
   * 在綜合設定彈窗中儲存個人暱稱、頭像與代表色
   */
  async handleSaveSettingsRunnerProfile() {
    const el = uiController.elements;
    const rawName = el.settingsRunnerName ? el.settingsRunnerName.value : '';
    const newName = sanitizeRunnerName(rawName, this.selfRunner.name || '熱血跑友');

    this.selfRunner.name = newName;
    if (this.draftSettingsProfile) {
      if (this.draftSettingsProfile.avatar) this.selfRunner.avatar = this.draftSettingsProfile.avatar;
      if (this.draftSettingsProfile.color) this.selfRunner.color = this.draftSettingsProfile.color;
    }

    if (!this.isDemoMode) {
      this.saveProfile();
    }
    chatController.updateSelfProfile(this.selfRunner);
    uiController.updateSelfStrip(this.selfRunner);

    const existingSelf = this.cachedRunners.get(this.selfRunner.id);
    if (this.latestSelfCoords || existingSelf) {
      const updatedData = {
        ...(existingSelf || {}),
        ...this.selfRunner,
        lat: this.latestSelfCoords ? this.latestSelfCoords.lat : existingSelf.lat,
        lng: this.latestSelfCoords ? this.latestSelfCoords.lng : existingSelf.lng,
        speed: this.latestSelfCoords ? this.latestSelfCoords.speed : (existingSelf?.speed || 0),
        heading: this.latestSelfCoords ? this.latestSelfCoords.heading : (existingSelf?.heading || 0),
        totalDistanceMeters: this.latestSelfCoords
          ? (this.latestSelfCoords.totalDistanceMeters || 0)
          : (existingSelf?.totalDistanceMeters || 0),
        isOnline: true,
        updatedAt: Date.now()
      };
      this.cachedRunners.set(this.selfRunner.id, updatedData);
      mapRenderer.updateRunner(this.selfRunner.id, updatedData, true);
      uiController.upsertRunner(
        this.selfRunner.id,
        updatedData,
        (id, r) => this.handleFocusRunner(id, r),
        (id, r) => this.handleKickRunner(id, r),
        this.selfRunner.isCaptain,
        this.captainId,
        (id, r) => this.openShoutForRunner(id, r)
      );
    }

    if (!this.isDemoMode) {
      try {
        await firebaseService.joinRoom(this.roomId, this.selfRunner);
      } catch (e) {
        console.warn('[App] 更新個人資料至雲端警告:', e);
      }
    }

    uiController.showToast(`個人暱稱已儲存為「${this.selfRunner.name}」，下次直接套用`, 'success');
  }

  /**
   * 清除應用程式所有快取檔案、Cookie 與本地暫存並重整
   * 智慧保留使用者設定的專屬個人暱稱，確保重整後下次直接套用
   */
  async clearAppCacheAndCookies() {
    const confirmed = confirm(
      '清除快取確認：\n\n這將會清除本程式在瀏覽器中的所有快取檔案、Cookie、房間小隊紀錄並重新載入最新版本。\n您的個人專屬暱稱會完整保留，下次開啟依然直接套用。\n\n確定要立即清除並重整嗎？'
    );
    if (!confirmed) return;

    uiController.showToast('正在清除快取與 Cookie（保留個人暱稱）...', 'info');

    try {
      // 備份個人專屬暱稱與頭像色彩設定
      const savedNickname = localStorage.getItem('runner_gps_saved_nickname') || this.selfRunner?.name;
      const savedAvatar = localStorage.getItem('runner_gps_saved_avatar') || this.selfRunner?.avatar;
      const savedColor = localStorage.getItem('runner_gps_saved_color') || this.selfRunner?.color;

      // 1. 清除 LocalStorage
      localStorage.clear();

      // 2. 清除 SessionStorage 並設定重整後提示旗標
      sessionStorage.clear();
      sessionStorage.setItem('runner_gps_just_cleared_cache', '1');

      // 3. 還原個人專屬暱稱設定，重整後下次直接套用
      if (savedNickname) localStorage.setItem('runner_gps_saved_nickname', savedNickname);
      if (savedAvatar) localStorage.setItem('runner_gps_saved_avatar', savedAvatar);
      if (savedColor) localStorage.setItem('runner_gps_saved_color', savedColor);

      // 3. 清除所有 Cookies
      const cookies = document.cookie.split(';');
      for (let i = 0; i < cookies.length; i++) {
        const cookie = cookies[i];
        const eqPos = cookie.indexOf('=');
        const name = eqPos > -1 ? cookie.substr(0, eqPos).trim() : cookie.trim();
        if (name) {
          document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/`;
          document.cookie = `${name}=;expires=Thu, 01 Jan 1970 00:00:00 GMT;path=/;domain=${window.location.hostname}`;
        }
      }

      // 4. 清除 CacheStorage API
      if (typeof window !== 'undefined' && 'caches' in window) {
        const cacheKeys = await window.caches.keys();
        await Promise.all(cacheKeys.map(key => window.caches.delete(key)));
      }

      // 5. 註銷 Service Workers
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const registrations = await navigator.serviceWorker.getRegistrations();
        for (const reg of registrations) {
          await reg.unregister();
        }
      }
    } catch (err) {
      console.warn('[App] 清除快取部分過程警告:', err);
    }

    // 6. 強制無快取重新載入網頁
    setTimeout(() => {
      const cleanUrl = window.location.origin + window.location.pathname + '?nocache=' + Date.now();
      window.location.replace(cleanUrl);
    }, 400);
  }

  async handleConfirmJoin() {
    const el = uiController.elements;
    const rawName = el.inputRunnerName ? el.inputRunnerName.value : '';
    const rawRoom = el.inputRoomId ? el.inputRoomId.value : '';
    const rawRoomName = el.inputRoomName ? el.inputRoomName.value : '';
    const rawRoomPwd = el.inputRoomPassword ? el.inputRoomPassword.value : '';

    this.selfRunner.name = sanitizeRunnerName(rawName, '小明隊長');
    const validatedRoom = validateAndSanitizeRoomId(rawRoom);

    if (!validatedRoom) {
      uiController.showToast('隊伍房間 ID 格式不符 (3~32位英數字)', 'error');
      return;
    }

    this.roomId = validatedRoom;
    localStorage.setItem('runner_gps_room_id', this.roomId);
    if (rawRoomName && rawRoomName.trim()) {
      this.roomName = sanitizeRoomName(rawRoomName, '跑友即時小隊');
      localStorage.setItem('runner_gps_room_name', this.roomName);
    } else {
      this.roomName = sanitizeRoomName(rawRoomName, this.roomName || '跑友即時小隊');
    }
    this.roomPassword = sanitizeRoomPassword(rawRoomPwd);
    this.hasRoomPassword = !!this.roomPassword;

    // 標記為已確認加入小隊
    localStorage.setItem('runner_gps_has_joined', 'true');
    this.saveProfile();
    uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
    uiController.setSelfRunnerId(this.selfRunner.id);
    mapRenderer.setSelfRunnerId(this.selfRunner.id);
    chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);

    const newUrl = new URL(window.location.href);
    newUrl.searchParams.set('room', this.roomId);
    if (this.roomPassword) {
      newUrl.searchParams.set('pwd', this.roomPassword);
    } else {
      newUrl.searchParams.delete('pwd');
    }
    window.history.replaceState({}, '', newUrl.toString());

    uiController.toggleJoinModal(false);
    await this.startServices();
  }

  async startServices() {
    // 1. 初始化 Google Maps
    try {
      await mapRenderer.loadGoogleMaps(this.config.googleMapsApiKey);
      mapRenderer.initMap('map', this.config.mapDefaults);
    } catch (err) {
      uiController.showToast(err.message, 'error');
    }

    // 2. 驗證房間密碼並加入 Firebase Realtime Database
    const fbReady = firebaseService.init(this.config.firebase);
    if (fbReady) {
      try {
        const joinRes = await firebaseService.verifyAndJoinRoom(
          this.roomId,
          this.roomName,
          this.roomPassword,
          this.selfRunner
        );

        // 同步已通過驗證之身分識別碼 (UID)
        uiController.setSelfRunnerId(this.selfRunner.id);
        mapRenderer.setSelfRunnerId(this.selfRunner.id);

        if (!joinRes.success && joinRes.reason === 'WRONG_PASSWORD') {
          // 密碼錯誤或需要密碼，彈出密碼輸入彈窗
          uiController.openPasswordModal(
            joinRes.roomName,
            async (inputPwd) => {
              this.roomPassword = sanitizeRoomPassword(inputPwd);
              const retryRes = await firebaseService.verifyAndJoinRoom(
                this.roomId,
                this.roomName,
                this.roomPassword,
                this.selfRunner
              );
              if (retryRes.success) {
                uiController.closePasswordModal();
                uiController.setSelfRunnerId(this.selfRunner.id);
                mapRenderer.setSelfRunnerId(this.selfRunner.id);
                this.roomName = retryRes.roomName || this.roomName;
                this.hasRoomPassword = retryRes.hasPassword;
                if (retryRes.captainId) {
                  this.captainId = retryRes.captainId;
                  this.selfRunner.isCaptain = !!retryRes.isCaptain;
                  this.saveProfile();
                  uiController.updateRole(this.selfRunner.isCaptain);
                  uiController.updateSelfStrip(this.selfRunner);
                }
                uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
                uiController.showToast(`密碼正確！已進入 [${this.roomName}]`, 'success');
                chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);
                this.subscribeRoomRunners();
              } else {
                uiController.showPasswordError('密碼錯誤，請重新確認！');
              }
            },
            () => {
              uiController.showToast('已取消加入受保護小隊', 'info');
            }
          );
          return;
        }

        if (joinRes.roomName && joinRes.roomName !== '跑友即時小隊') {
          this.roomName = joinRes.roomName;
          localStorage.setItem('runner_gps_room_name', this.roomName);
        } else if (this.roomName && this.roomName !== '跑友即時小隊') {
          // 若本機有自訂名稱，但 Firebase 還是預設名稱，立即同步至 Firebase
          await firebaseService.updateRoomMetadata(this.roomId, this.roomName, this.roomPassword);
        }
        if (joinRes.captainId) {
          this.captainId = joinRes.captainId;
          this.selfRunner.isCaptain = !!joinRes.isCaptain;
          this.saveProfile();
          uiController.updateRole(this.selfRunner.isCaptain);
          uiController.updateSelfStrip(this.selfRunner);
        }
        this.hasRoomPassword = joinRes.hasPassword;
        uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
        uiController.showToast(`已成功加入小隊 [${this.roomName}]`, 'success');

        chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);
        this.subscribeRoomRunners();
      } catch (err) {
        console.error('[App] Firebase 加入房間失敗:', err);
      }
    }

    // 3. 自動啟動 GPS 追蹤
    this.startTracking();

    // 4. 啟動在線心跳與「離線 3 分鐘自動退出小隊」定期清理機制
    this.startHeartbeatAndSweep();
  }

  /**
   * 啟動在線心跳包與離線 3 分鐘自動清理排程
   */
  startHeartbeatAndSweep() {
    // 清除舊定時器
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    if (this.offlineSweepTimer) clearInterval(this.offlineSweepTimer);

    // 每 25 秒發送一次心跳包，維持線上活躍狀態與最新電量
    this.heartbeatTimer = setInterval(() => {
      firebaseService.sendHeartbeat(batteryService.level);
    }, 25000);

    // 每 15 秒掃描一次小隊成員，若有人離線超過 3 分鐘 (180,000 ms) 自動移出小隊
    this.offlineSweepTimer = setInterval(() => {
      this.checkOfflineRunnersSweep();
    }, 15000);
  }

  /**
   * 檢查並自動移出離線超過 3 分鐘的跑友
   */
  checkOfflineRunnersSweep() {
    const now = Date.now();
    const THREE_MINUTES_MS = 3 * 60 * 1000; // 3 分鐘

    for (const [runnerId, runner] of this.cachedRunners.entries()) {
      if (runnerId === this.selfRunner.id) continue;

      const lastActive = runner.updatedAt || runner.lastSeen || runner.joinedAt || 0;
      const isOverdue = (now - lastActive) > THREE_MINUTES_MS;
      const isOfflineTimeout = (runner.isOnline === false) && ((now - (runner.lastSeen || lastActive)) > THREE_MINUTES_MS);

      if (isOverdue || isOfflineTimeout) {
        console.log(`[App] 跑友 ${runner.name} (${runnerId}) 已離線超過 3 分鐘，自動退出隊伍`);
        
        // 若自己是隊長，自 Firebase Realtime Database 移除該節點
        if (this.selfRunner && this.selfRunner.isCaptain) {
          firebaseService.kickRunner(this.roomId, runnerId);
        } else {
          // 一般隊友端本機立即移除
          this.handleRunnerRemoved(runnerId);
        }

        uiController.showToast(`跑友「${runner.name || '跑友'}」離線已滿 3 分鐘，已自動移出小隊`, 'info');
      }
    }
  }

  subscribeRoomRunners() {
    // 監聽小隊跑友位置與狀態
    firebaseService.subscribeToRoom(
      this.roomId,
      (runnerId, runnerData) => {
        this.handleRunnerUpdated(runnerId, runnerData);
      },
      (runnerId) => {
        this.handleRunnerRemoved(runnerId);
      }
    );

    // 監聽小隊名稱、密碼與隊長身份變更 (全體跑友同步更新)
    firebaseService.subscribeToRoomMetadata(this.roomId, (meta) => {
      if (meta) {
        if (meta.name) {
          this.roomName = meta.name;
          this.hasRoomPassword = !!meta.hasPassword;
          localStorage.setItem('runner_gps_room_name', this.roomName);
          uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
          chatController.updateRoomName(this.roomName);
        }
        if (meta.captainId) {
          this.captainId = meta.captainId;
          const wasCaptain = this.selfRunner.isCaptain;
          const nowCaptain = (this.selfRunner.id === meta.captainId);
          this.selfRunner.isCaptain = nowCaptain;
          this.saveProfile();
          if (wasCaptain !== nowCaptain) {
            uiController.showToast(nowCaptain ? '您已成為本小隊隊長' : '您目前為小隊隊友', 'info');
          }
          uiController.updateRole(this.selfRunner.isCaptain);
          uiController.updateSelfStrip(this.selfRunner);
          this.refreshLeaderboardUI();
        }
      }
    });
  }

  startTracking() {
    this.isTracking = true;

    // 註冊關屏背景定位 GPS 脈衝回呼（供 WakeLock 開關反覆切換時維持一致）
    const gpsPulseCb = (pos) => geolocationService.ingestPosition(pos);
    uiController.setWakelockPulseCallback(gpsPulseCb);

    // 啟動關屏背景保活與 GPS 脈衝 (支援手機螢幕物理關閉後持續在背景定位)
    backgroundTrackingService.start(gpsPulseCb);
    uiController.updateWakelockSwitchUI(true);

    geolocationService.startTracking(
      this.config.geolocation,
      (coordsData) => {
        this.handleLocationUpdate(coordsData);
      },
      (error) => {
        console.warn('[App] GPS 定位獲取中或受限，啟動桌機平滑模擬:', error.message);
        // 若在室內電腦無 GPS，自動開啟模擬跑步確保畫面運作流暢
        if (!this.latestSelfCoords) {
          geolocationService.startMockTracking(
            this.config.mapDefaults.lat,
            this.config.mapDefaults.lng,
            (coords) => this.handleLocationUpdate(coords)
          );
        }
      }
    );
  }

  handleLocationUpdate(coordsData) {
    if (this.isDemoMode) return;
    this.latestSelfCoords = coordsData;
    const batteryInfo = batteryService.getBatteryInfo();
    const batteryLevel = batteryInfo.level;

    const selfData = {
      ...this.selfRunner,
      lat: coordsData.lat,
      lng: coordsData.lng,
      accuracy: coordsData.accuracy,
      speed: coordsData.speed,
      heading: coordsData.heading,
      totalDistanceMeters: coordsData.totalDistanceMeters || 0,
      battery: batteryLevel,
      isOnline: true,
      updatedAt: Date.now()
    };

    // 本機 Optimistic UI 零延遲更新
    this.cachedRunners.set(this.selfRunner.id, selfData);
    mapRenderer.updateRunner(this.selfRunner.id, selfData, true);
    uiController.upsertRunner(
      this.selfRunner.id,
      selfData,
      (id, r) => this.handleFocusRunner(id, r),
      (id, r) => this.handleKickRunner(id, r),
      this.selfRunner.isCaptain,
      this.captainId,
      (id, r) => this.openShoutForRunner(id, r)
    );
    uiController.updateSelfStrip(selfData);

    if (!this.hasInitiallyCentered) {
      mapRenderer.panTo(coordsData.lat, coordsData.lng, 16);
      this.hasInitiallyCentered = true;
    }

    // 推送至 Firebase
    firebaseService.updateLocation({
      ...coordsData,
      battery: batteryLevel
    });
  }

  handleRunnerUpdated(runnerId, runnerData) {
    if (this.isDemoMode) return;
    this.cachedRunners.set(runnerId, runnerData);
    const isSelf = runnerId === this.selfRunner.id;

    // 1. 雙軌雲端聊天室即時接收與過去 1 小時紀錄自動載入（置於 45 秒語音過濾之外，確保 0s~60m 全數載入）
    const remoteChatBatch = [];
    if (runnerData.chatLog && typeof runnerData.chatLog === 'object') {
      Object.entries(runnerData.chatLog).forEach(([key, entry]) => {
        if (!entry || typeof entry !== 'object') return;
        remoteChatBatch.push({
          ...entry,
          id: entry.id || key,
          senderId: entry.senderId || runnerId,
          senderName: entry.senderName || runnerData.name || '熱血跑友',
          senderColor: entry.senderColor || runnerData.color || '#FF5E1A'
        });
      });
    }
    if (runnerData.latestShout && runnerData.latestShout.text) {
      const sh = runnerData.latestShout;
      const shTime = Number(sh.localTimestamp) || Number(sh.timestamp) || 0;
      const shRawId = sh.id || `${shTime}_${sh.text}`;
      const detId = String(shRawId).startsWith('shout_') ? String(shRawId) : `shout_${shRawId}`;
      remoteChatBatch.push({
        id: detId,
        senderId: runnerId,
        senderName: runnerData.name || '熱血跑友',
        senderColor: runnerData.color || '#FF5E1A',
        text: sh.text,
        type: 'shout',
        shoutType: sh.type || 'cheer',
        localTimestamp: shTime
      });
    }
    if (remoteChatBatch.length > 0) {
      chatController.ingestRemoteMessages(remoteChatBatch, { source: 'runner-relay' });
    }

    // 2. 處理最新即時語音喊話 (僅 45 秒內新喊話播報叮咚鈴聲、語音朗讀、震動與地圖氣泡，避免剛進房洗版)
    if (runnerData.latestShout && runnerData.latestShout.text) {
      const shout = runnerData.latestShout;
      const shoutId = shout.id || `${shout.localTimestamp || shout.timestamp}_${shout.text}`;
      const lastId = this.lastProcessedShouts.get(runnerId);
      const shoutTime = shout.localTimestamp || shout.timestamp || 0;

      const isNewShout = shoutId && shoutId !== lastId;
      const isNotExpired = !shoutTime || Math.abs(Date.now() - shoutTime) < 45000;

      if (isNewShout && isNotExpired) {
        this.lastProcessedShouts.set(runnerId, shoutId);

        if (!isSelf) {
          speechService.speak(shout.text, runnerData.name);
          speechService.vibrate([120, 60, 120]);
          uiController.showToast(`${runnerData.name}：${shout.text}`, 'info');
        }

        mapRenderer.showShoutBubble(runnerId, shout.text, runnerData.avatar);
      }
    }

    mapRenderer.updateRunner(runnerId, runnerData, isSelf);
    uiController.upsertRunner(
      runnerId,
      runnerData,
      (id, r) => this.handleFocusRunner(id, r),
      (id, r) => this.handleKickRunner(id, r),
      this.selfRunner.isCaptain,
      this.captainId,
      (id, r) => this.openShoutForRunner(id, r)
    );

    if (isSelf) {
      uiController.updateSelfStrip(runnerData);
    }
  }

  /**
   * 發送一鍵快捷語音/泡泡喊話（以相同 shout.id 雙軌同步至雲端 chatLog 與 1 小時聊天室，確保無重複）
   */
  async handleSendShout(text, type = 'cheer', targetRunnerId = null) {
    if (!text) return;
    speechService.primeAudio();

    let success = false;
    let shoutMeta = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type,
      shoutType: type,
      localTimestamp: Date.now()
    };

    if (!this.isDemoMode) {
      const shoutRes = await firebaseService.sendQuickShout(text, type, targetRunnerId);
      success = !!(shoutRes && shoutRes.ok);
      if (shoutRes && shoutRes.shout) {
        shoutMeta = { ...shoutRes.shout, shoutType: shoutRes.shout.type || type };
      }
    }

    // 同步寫入雙軌雲端 chatLog / messages 與 1 小時隊伍聊天紀錄（確定性 ID：shout_{shout.id}）
    chatController.recordShoutMessage(text, this.selfRunner, shoutMeta);

    mapRenderer.showShoutBubble(this.selfRunner.id, text, this.selfRunner.avatar);
    if (success) {
      uiController.showToast(`已廣播喊話：「${text}」`, 'success');
      speechService.vibrate([80]);
    } else if (this.isDemoMode) {
      uiController.showToast(`已送出模擬喊話並同步至聊天室：「${text}」`, 'success');
    } else {
      uiController.showToast(`喊話已寫入本機 1 小時聊天室：「${text}」`, 'info');
    }
  }

  /**
   * 對特定隊友開啟喊話對話視窗
   */
  openShoutForRunner(runnerId, runner) {
    speechService.primeAudio();
    this.shoutTargetRunnerId = runnerId;
    this.shoutTargetRunnerName = runner?.name || null;
    uiController.openQuickShoutModal(runner, () => {
      this.shoutTargetRunnerId = null;
      this.shoutTargetRunnerName = null;
    });
  }

  handleRunnerRemoved(runnerId) {
    this.cachedRunners.delete(runnerId);

    // 若自己被隊長移出小隊
    if (runnerId === this.selfRunner.id) {
      geolocationService.stopTracking();
      backgroundTrackingService.stop();
      uiController.updateWakelockSwitchUI(false);

      // 隨機生成 3 個大寫英文字母加上 3 個數字代碼 (如 ABC-123)
      const prevRoomId = this.roomId;
      let newRandomRoom = generateRandomRoomCode();
      let attempts = 0;
      while (newRandomRoom === prevRoomId && attempts < 10) {
        newRandomRoom = generateRandomRoomCode();
        attempts += 1;
      }
      this.roomId = newRandomRoom;
      this.roomName = '跑友即時小隊';
      this.roomPassword = null;
      this.hasRoomPassword = false;
      this.captainId = null;
      this.selfRunner.isCaptain = true;

      // 標記為未加入狀態並儲存新隨機代碼至本機
      localStorage.setItem('runner_gps_room_id', this.roomId);
      localStorage.setItem('runner_gps_room_name', this.roomName);
      localStorage.setItem('runner_gps_has_joined', 'false');

      // 清除本地跑友暫存與地圖標記
      this.cachedRunners.clear();
      this.latestSelfCoords = null;
      if (mapRenderer && mapRenderer.runners) {
        mapRenderer.clearAllRunners(false);
      }
      uiController.clearRunners(false);
      uiController.setFocusedRunner(null);
      this.refreshLeaderboardUI();
      uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
      uiController.updateRole(this.selfRunner.isCaptain);
      chatController.attachRoom(this.roomId, this.roomName, this.selfRunner);

      // 清除網址參數
      const cleanUrl = new URL(window.location.origin + window.location.pathname);
      window.history.replaceState({}, '', cleanUrl.toString());

      uiController.showToast(`您已被隊長移出小隊，已生成新代碼 [${this.roomId}]`, 'error');

      // 自動開啟小隊設定彈窗
      setTimeout(() => {
        this.draftSettingsProfile = {
          avatar: this.selfRunner.avatar,
          color: this.selfRunner.color
        };
        uiController.openCaptainSettingsModal(this.roomName, this.roomId, this.roomPassword, this.selfRunner, true);
      }, 800);
      return;
    }

    if (uiController.focusedRunnerId === runnerId) {
      uiController.setFocusedRunner(null);
    }
    mapRenderer.removeRunner(runnerId);
    uiController.removeRunner(
      runnerId,
      (id, r) => this.handleFocusRunner(id, r),
      (id, r) => this.handleKickRunner(id, r),
      this.selfRunner.isCaptain,
      this.captainId,
      (id, r) => this.openShoutForRunner(id, r)
    );
  }

  /**
   * 點選隊友卡片：將隊友平滑移至地圖正中央、標示聚焦狀態，並自動滑動手機視角至地圖
   */
  handleFocusRunner(runnerId, runner) {
    const runnerName = runner?.name || '跑友';
    const fallbackLat = runnerId === this.selfRunner?.id ? this.latestSelfCoords?.lat : null;
    const fallbackLng = runnerId === this.selfRunner?.id ? this.latestSelfCoords?.lng : null;
    const lat = Number.isFinite(runner?.lat) ? runner.lat : fallbackLat;
    const lng = Number.isFinite(runner?.lng) ? runner.lng : fallbackLng;

    if (!Number.isFinite(lat) || !Number.isFinite(lng)) {
      uiController.showToast(`「${runnerName}」尚未回傳定位座標`, 'warning');
      return;
    }

    this.switchView('map');
    uiController.setFocusedRunner(runnerId);

    // 1. 嘗試透過地圖專屬聚焦 (包含標記跳動動畫與彈出即時氣泡)
    const focused = mapRenderer.focusRunner(runnerId);
    if (!focused) {
      mapRenderer.panTo(lat, lng, 17);
    }

    // 2. 在手機螢幕上，自動平滑滾動畫面回到頂部地圖，讓使用者清楚看見隊友
    const mapElement = document.getElementById('map');
    if (mapElement) {
      mapElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    if (runner?.isOnline === false) {
      uiController.showToast(`已聚焦「${runnerName}」最後已知位置（已離線）`, 'info');
    } else {
      uiController.showToast(`已聚焦「${runnerName}」位置`, 'success');
    }
  }

  /**
   * 隊長移出/刪除隊友
   */
  async handleKickRunner(runnerId, runner) {
    if (!this.selfRunner.isCaptain) {
      uiController.showToast('只有隊長有權限移出隊友', 'warning');
      return;
    }

    const runnerName = runner?.name || '此跑友';
    const confirmed = confirm(`隊長權限確認：\n確定要將「${runnerName}」移出小隊嗎？`);
    if (!confirmed) return;

    if (this.isDemoMode) {
      this.handleRunnerRemoved(runnerId);
      uiController.showToast(`已自模擬小隊移出「${runnerName}」`, 'success');
      return;
    }

    try {
      await firebaseService.kickRunner(this.roomId, runnerId);
      uiController.showToast(`已成功將「${runnerName}」移出小隊`, 'success');
    } catch (err) {
      console.error('[App] 移出隊友出錯:', err);
      uiController.showToast('移出隊友失敗，請重試', 'error');
    }
  }

  /**
   * 載入 mock_squad_data.json 離線/驗證資料集
   */
  async loadMockDataset() {
    if (this.mockDataCache) return this.mockDataCache;
    const res = await fetch('./mock_squad_data.json', { cache: 'no-cache' });
    if (!res.ok) {
      throw new Error(`無法載入模擬資料集 (HTTP ${res.status})`);
    }
    this.mockDataCache = await res.json();
    return this.mockDataCache;
  }

  /**
   * 套用模擬小隊場景（multiRunner / soloBoundary），供離線展示與完整互動驗證
   */
  async applyDemoScenario(scenarioKey = 'multiRunner', { asTeammate = false } = {}) {
    try {
      const dataset = await this.loadMockDataset();
      const scenario = dataset?.scenarios?.[scenarioKey];
      if (!scenario || !Array.isArray(scenario.runners)) {
        uiController.showToast('找不到指定的模擬場景資料', 'error');
        return;
      }

      // 停止即時 GPS / Firebase 背景覆蓋，確保模擬狀態穩定
      geolocationService.stopTracking();
      firebaseService.unsubscribe();
      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      if (this.offlineSweepTimer) clearInterval(this.offlineSweepTimer);

      this.isDemoMode = true;
      this.currentDemoScenario = scenarioKey;
      this.demoAsTeammate = !!asTeammate;

      this.roomId = scenario.roomId || 'RUN-888';
      this.roomName = scenario.roomName || '大安河濱夜跑團';
      this.captainId = scenario.captainId || null;
      this.roomPassword = null;
      this.hasRoomPassword = false;

      const targetSelfId = (asTeammate && scenario.teammateViewerId)
        ? scenario.teammateViewerId
        : (scenario.selfRunnerId || scenario.runners[0]?.id);
      const selfSource = scenario.runners.find((r) => r.id === targetSelfId) || scenario.runners[0];

      this.selfRunner = {
        id: selfSource.id,
        name: selfSource.name,
        avatar: selfSource.avatar,
        color: selfSource.color,
        isCaptain: selfSource.id === this.captainId,
        battery: selfSource.battery
      };

      this.latestSelfCoords = {
        lat: selfSource.lat,
        lng: selfSource.lng,
        speed: selfSource.speed || 0,
        heading: 0,
        totalDistanceMeters: selfSource.totalDistanceMeters || 0
      };

      this.cachedRunners.clear();
      mapRenderer.clearAllRunners(false);
      uiController.clearRunners(false);
      uiController.setFocusedRunner(null);

      uiController.setSelfRunnerId(this.selfRunner.id);
      mapRenderer.setSelfRunnerId(this.selfRunner.id);
      uiController.renderRoomDetails(this.roomId, this.roomName, this.hasRoomPassword);
      uiController.updateRole(this.selfRunner.isCaptain);
      uiController.setDemoMode(true, this.selfRunner.isCaptain ? '模擬·隊長' : '模擬·隊友');

      const now = Date.now();
      scenario.runners.forEach((raw) => {
        const updatedAt = now - ((Number(raw.minutesAgoUpdated) || 0) * 60 * 1000);
        const runnerData = {
          ...raw,
          updatedAt,
          lastSeen: updatedAt
        };
        this.cachedRunners.set(raw.id, runnerData);
        const isSelf = raw.id === this.selfRunner.id;
        mapRenderer.updateRunner(raw.id, runnerData, isSelf);
        uiController.cachedRunners.set(raw.id, runnerData);
      });

      uiController.updateSelfStrip(this.cachedRunners.get(this.selfRunner.id) || this.selfRunner);
      this.refreshLeaderboardUI();

      // 掛載 1 小時模擬聊天室紀錄（自動過濾 >60m 的過期邊界訊息）
      chatController.attachRoom(this.roomId, this.roomName, this.selfRunner, { skipCloud: true });
      const chatRes = chatController.loadMockMessages(scenario.messages || []);

      mapRenderer.fitAllRunners();
      uiController.closeCaptainSettingsModal();

      const roleText = this.selfRunner.isCaptain ? '隊長視角' : '隊友唯讀視角';
      const filteredNote = chatRes.filteredExpired > 0
        ? `（聊天室已自動過濾 ${chatRes.filteredExpired} 則逾 1 小時訊息）`
        : '';
      uiController.showToast(
        `已載入模擬場景「${this.roomName}」${scenario.runners.length} 人 · ${roleText}${filteredNote}`,
        'success'
      );
    } catch (err) {
      console.error('[App] 載入模擬資料集失敗:', err);
      uiController.showToast(`載入模擬資料失敗：${err.message}`, 'error');
    }
  }

  /**
   * 切換模擬隊長 / 隊友唯讀視角（驗證設定權限與踢人按鈕隱藏）
   */
  async toggleDemoRole() {
    if (!this.isDemoMode || this.currentDemoScenario !== 'multiRunner') {
      await this.applyDemoScenario('multiRunner', { asTeammate: true });
      return;
    }
    await this.applyDemoScenario('multiRunner', { asTeammate: !this.demoAsTeammate });
  }

  /**
   * 模擬進入受密碼保護小隊（SEC-520 / 密碼 RUN2026）
   */
  async openDemoProtectedRoom() {
    try {
      const dataset = await this.loadMockDataset();
      const cfg = dataset?.protectedRoomCase;
      if (!cfg) return;

      uiController.openPasswordModal(
        `${cfg.roomName} (${cfg.roomId})`,
        (inputPwd) => {
          const normalized = sanitizeRoomPassword(inputPwd);
          if (normalized && normalized === cfg.validPassword) {
            uiController.closePasswordModal();
            this.isDemoMode = true;
            this.roomId = cfg.roomId;
            this.roomName = cfg.roomName;
            this.roomPassword = cfg.validPassword;
            this.hasRoomPassword = true;
            uiController.setDemoMode(true, '模擬·密碼房');
            uiController.renderRoomDetails(this.roomId, this.roomName, true);
            chatController.updateRoomName(this.roomName);
            uiController.showToast(`密碼正確！已解鎖進入 [${this.roomName} · ${this.roomId}]`, 'success');
          } else {
            uiController.showPasswordError(cfg.expectedErrorMsg || '密碼錯誤，請重新確認小隊密碼');
          }
        },
        () => {
          uiController.showToast('已取消加入受保護小隊', 'info');
        }
      );
    } catch (err) {
      uiController.showToast(`無法啟動密碼房模擬：${err.message}`, 'error');
    }
  }

  /**
   * 取得外部隊友可訪問的公開分享基底網址
   * 解決原生 APP (Capacitor) 於手機內部以 https://localhost 或 capacitor:// 運行時，
   * 產生的邀請連結與 QR Code 變成 localhost 導致隊友點開無法連線的問題。
   */
  getPublicShareBaseUrl() {
    const origin = window.location.origin || '';
    const isLocalhostOrApp = origin.includes('localhost') || 
                             origin.includes('127.0.0.1') || 
                             origin.includes('capacitor://') ||
                             origin.includes('file://');

    if (isLocalhostOrApp) {
      // 指向公開上線之正式網址 (GitHub Pages)，確保任何隊友手機皆可一鍵連上
      return this.config.publicShareUrl || 'https://me39202002-creator.github.io/runner-gps/';
    }

    // 若本來就在正式公開網域 (例如 GitHub Pages)，則使用當前頁面網址
    let basePath = window.location.origin + window.location.pathname;
    if (!basePath.endsWith('/')) {
      basePath += '/';
    }
    return basePath;
  }

  showInviteModal() {
    const inviteUrl = new URL(this.getPublicShareBaseUrl());
    inviteUrl.searchParams.set('room', this.roomId);
    if (this.roomPassword) {
      // 產生的連結包含房間代碼
      inviteUrl.searchParams.set('pwd', this.roomPassword);
    }
    uiController.openInviteModal(inviteUrl.toString(), this.roomId, this.roomName, this.roomPassword);
  }

  async copyInviteUrl() {
    const inviteUrl = new URL(this.getPublicShareBaseUrl());
    inviteUrl.searchParams.set('room', this.roomId);
    if (this.roomPassword) {
      inviteUrl.searchParams.set('pwd', this.roomPassword);
    }
    const urlStr = inviteUrl.toString();
    const ok = await this.copyTextSafe(urlStr);
    if (ok) {
      uiController.showToast(
        this.roomPassword
          ? '邀請連結已複製！隊友點開可自動帶入密碼加入'
          : '邀請連結已複製！分享給跑友即可加入',
        'success'
      );
    } else {
      uiController.showToast(`邀請網址: ${urlStr}`, 'info');
    }
  }

  prefillSettings() {
    const el = uiController.elements;
    if (el.inputGoogleKey) el.inputGoogleKey.value = this.config.googleMapsApiKey || '';
    if (el.inputFirebaseDbUrl) el.inputFirebaseDbUrl.value = this.config.firebase.databaseURL || '';
    if (el.inputFirebaseApiKey) el.inputFirebaseApiKey.value = this.config.firebase.apiKey || '';
  }

  saveSettings() {
    const el = uiController.elements;
    const newConfig = {
      googleMapsApiKey: el.inputGoogleKey.value.trim(),
      firebase: {
        ...this.config.firebase,
        apiKey: el.inputFirebaseApiKey.value.trim(),
        databaseURL: el.inputFirebaseDbUrl.value.trim()
      }
    };
    saveCustomConfig(newConfig);
    uiController.showToast('設定已儲存，正在重新整理...', 'success');
    setTimeout(() => window.location.reload(), 600);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new App();
  app.init();
});
