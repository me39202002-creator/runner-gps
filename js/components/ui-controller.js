/**
 * @file ui-controller.js
 * @description UI 控制層：瑞士戶外儀表板美學 (Swiss Endurance Telemetry)
 * 負責排行榜渲染、QR Code 彈窗、螢幕防休眠 (WakeLock)、口袋黑屏 (Pocket Mode) 及數據儀表板更新。
 * 嚴格採用 safe DOM、textContent 與 createSvgIcon (createElementNS)，零 innerHTML XSS 漏洞與零裝飾性 Emoji。
 */

import { createSafeElement } from '../security.js';
import { createSvgIcon } from './svg-icon.js';
import { formatPace } from '../services/geolocation-service.js';
import { backgroundTrackingService } from '../services/background-tracking-service.js';
import { batteryService } from '../services/battery-service.js';
import { speechService } from '../services/speech-service.js';

const AVATAR_ACTIVE_CLASSES = ['border-[#FF5E1A]', 'bg-[#FF5E1A]/15'];
const COLOR_ACTIVE_CLASSES = ['ring-2', 'ring-offset-2', 'ring-offset-[#141619]', 'ring-[#FF5E1A]'];

class UIController {
  constructor() {
    this.elements = {};
    this.cachedRunners = new Map();
    this.selfRunnerId = null;
    this.focusedRunnerId = null;
    this.sortMode = 'distance'; // 'distance' | 'pace' | 'speed'
    this.lastDashboardArgs = null;
    this.wakeLock = null;
    this.isWakelockActive = true;
    this.wakelockOpSeq = 0;
    this.wakelockPulseCallback = null;
    this.pocketHintTimer = null;
    this.batteryLevel = null;
    this.qrCodeInstance = null;
  }

  /**
   * 快取 DOM 元素（100% 保留所有既有 ID 相容性）
   */
  init() {
    this.elements = {
      // 頂部導航
      headerRoomDisplay: document.getElementById('header-room-display'),
      headerLockIcon: document.getElementById('header-lock-icon'),
      headerModeTag: document.getElementById('header-mode-tag'),
      statRealCount: document.getElementById('stat-real-count'),
      statOnlineCount: document.getElementById('stat-online-count'),
      btnTopInvite: document.getElementById('btn-top-invite'),
      btnTopInviteMobile: document.getElementById('btn-top-invite-mobile'),
      btnToggleWakelock: document.getElementById('btn-toggle-wakelock'),
      btnToggleWakelockMobile: document.getElementById('btn-toggle-wakelock-mobile'),
      wakelockBtnText: document.getElementById('wakelock-btn-text'),
      wakelockSwitchTrack: document.getElementById('wakelock-switch-track'),
      wakelockSwitchTrackMobile: document.getElementById('wakelock-switch-track-mobile'),
      btnSettingsToggleWakelock: document.getElementById('btn-settings-toggle-wakelock'),
      wakelockSwitchTrackSettings: document.getElementById('wakelock-switch-track-settings'),
      settingsWakelockStatusText: document.getElementById('settings-wakelock-status-text'),
      btnPocketMode: document.getElementById('btn-pocket-mode'),
      btnPocketModeMobile: document.getElementById('btn-pocket-mode-mobile'),

      // 分段頁籤切換（即時地圖 / 聊天室）
      navTabMap: document.getElementById('nav-tab-map'),
      navTabChat: document.getElementById('nav-tab-chat'),
      navTabMapMobile: document.getElementById('nav-tab-map-mobile'),
      navTabChatMobile: document.getElementById('nav-tab-chat-mobile'),
      viewLiveMap: document.getElementById('view-live-map'),
      viewRoomChat: document.getElementById('view-room-chat'),
      chatLivePace: document.getElementById('chat-live-pace'),

      // 跑者狀態條
      roleBadge: document.getElementById('role-badge'),
      stripRunnerAvatar: document.getElementById('strip-runner-avatar'),
      stripRunnerName: document.getElementById('strip-runner-name'),
      btnEditMyNickname: document.getElementById('btn-edit-my-nickname'),
      stripPace: document.getElementById('strip-pace'),
      stripSpeed: document.getElementById('strip-speed'),
      stripBatteryBadge: document.getElementById('strip-battery-badge'),
      stripBatteryIcon: document.getElementById('strip-battery-icon'),
      stripBatteryText: document.getElementById('strip-battery-text'),
      stripRunningPhase: document.getElementById('strip-running-phase'),
      teamRealCount: document.getElementById('team-real-count'),
      btnJumpTeam: document.getElementById('btn-jump-team'),

      // 自訂暱稱彈窗
      nicknameModal: document.getElementById('nickname-modal'),
      btnCloseNicknameModal: document.getElementById('btn-close-nickname-modal'),
      inputCustomNickname: document.getElementById('input-custom-nickname'),
      nicknameAvatarSelector: document.getElementById('nickname-avatar-selector'),
      nicknameColorSelector: document.getElementById('nickname-color-selector'),
      btnSaveNickname: document.getElementById('btn-save-nickname'),

      // 地圖浮動控制
      btnQuickShout: document.getElementById('btn-quick-shout'),
      btnOpenChatTab: document.getElementById('btn-open-chat-tab'),
      mapRunnerRatio: document.getElementById('map-runner-ratio'),
      mapTypeSwitch: document.getElementById('map-type-switch'),
      btnMapRoadmap: document.getElementById('btn-map-roadmap'),
      btnMapSatellite: document.getElementById('btn-map-satellite'),
      btnRecenterSelf: document.getElementById('btn-recenter-self'),
      btnFitAll: document.getElementById('btn-fit-all'),
      btnFitCount: document.getElementById('btn-fit-count'),

      // 儀表板與數據
      dashTeamTitle: document.getElementById('dash-team-title'),
      captainBadge: document.getElementById('captain-badge'),
      demoModeBadge: document.getElementById('demo-mode-badge'),
      btnOpenCaptainSettings: document.getElementById('btn-open-captain-settings'),
      dashRoomId: document.getElementById('dash-room-id'),
      dashRealCount: document.getElementById('dash-real-count'),
      dashOnlineCount: document.getElementById('dash-online-count'),
      btnCopyRoom: document.getElementById('btn-copy-room'),
      btnInviteModal: document.getElementById('btn-invite-modal'),
      statTeamDistance: document.getElementById('stat-team-distance'),
      statActiveRunners: document.getElementById('stat-active-runners'),
      statOnlineNum: document.getElementById('stat-online-num'),
      leaderboardSortBar: document.getElementById('leaderboard-sort-bar'),
      btnSortDistance: document.getElementById('btn-sort-distance'),
      btnSortPace: document.getElementById('btn-sort-pace'),
      btnSortSpeed: document.getElementById('btn-sort-speed'),
      leaderboardContainer: document.getElementById('leaderboard-container'),
      leaderboardSoloHint: document.getElementById('leaderboard-solo-hint'),
      footerRoomId: document.getElementById('footer-room-id'),
      btnLeaveTeam: document.getElementById('btn-leave-team'),

      // 邀請彈窗
      inviteModal: document.getElementById('invite-modal'),
      qrcodeContainer: document.getElementById('qrcode'),
      inviteRoomNameDisplay: document.getElementById('invite-room-name-display'),
      inviteRoomCode: document.getElementById('invite-room-code'),
      inviteRoomPwdDisplay: document.getElementById('invite-room-pwd-display'),
      btnCopyInviteLink: document.getElementById('btn-copy-invite-link'),
      btnCloseInvite: document.getElementById('btn-close-invite'),

      // 密碼驗證彈窗
      passwordModal: document.getElementById('password-modal'),
      pwdModalRoomName: document.getElementById('pwd-modal-room-name'),
      inputVerifyPassword: document.getElementById('input-verify-password'),
      pwdErrorMsg: document.getElementById('pwd-error-msg'),
      pwdErrorText: document.getElementById('pwd-error-text'),
      btnConfirmVerifyPwd: document.getElementById('btn-confirm-verify-pwd'),
      btnCancelVerifyPwd: document.getElementById('btn-cancel-verify-pwd'),

      // 隊長專屬設定彈窗 (綜合設定彈窗)
      captainSettingsModal: document.getElementById('captain-settings-modal'),
      btnCloseCaptainSettings: document.getElementById('btn-close-captain-settings'),
      inputCaptainTeamName: document.getElementById('input-captain-team-name'),
      inputCaptainTeamCode: document.getElementById('input-captain-team-code'),
      inputCaptainTeamPwd: document.getElementById('input-captain-team-pwd'),
      btnCaptainClearPwd: document.getElementById('btn-captain-clear-pwd'),
      btnSaveCaptainSettings: document.getElementById('btn-save-captain-settings'),
      settingsTeamPermBadge: document.getElementById('settings-team-perm-badge'),
      settingsTeamTeammateNotice: document.getElementById('settings-team-teammate-notice'),
      btnTopSettings: document.getElementById('btn-top-settings'),
      btnTopSettingsMobile: document.getElementById('btn-top-settings-mobile'),
      btnClearAppCache: document.getElementById('btn-clear-app-cache'),
      btnSettingsSaveProfile: document.getElementById('btn-settings-save-profile'),
      btnSettingsLeaveTeam: document.getElementById('btn-settings-leave-team'),
      settingsRunnerName: document.getElementById('settings-runner-name'),
      settingsAvatarSelector: document.getElementById('settings-avatar-selector'),
      settingsColorSelector: document.getElementById('settings-color-selector'),
      btnDemoLoadSquad: document.getElementById('btn-demo-load-squad'),
      btnDemoLoadSolo: document.getElementById('btn-demo-load-solo'),
      btnDemoTestProtected: document.getElementById('btn-demo-test-protected'),
      btnDemoToggleRole: document.getElementById('btn-demo-toggle-role'),

      // 口袋黑屏
      pocketBlackScreen: document.getElementById('pocket-black-screen'),
      pocketWakeHint: document.getElementById('pocket-wake-hint'),

      // 備用加入/設定 Modal
      joinModal: document.getElementById('join-modal'),
      inputRunnerName: document.getElementById('input-runner-name'),
      inputRoomId: document.getElementById('input-room-id'),
      inputRoomName: document.getElementById('input-room-name'),
      inputRoomPassword: document.getElementById('input-room-password'),
      avatarSelector: document.getElementById('avatar-selector'),
      colorSelector: document.getElementById('color-selector'),
      btnConfirmJoin: document.getElementById('btn-confirm-join'),

      settingsModal: document.getElementById('settings-modal'),
      btnCloseSettings: document.getElementById('btn-close-settings'),
      inputGoogleKey: document.getElementById('input-google-key'),
      inputFirebaseDbUrl: document.getElementById('input-firebase-dburl'),
      inputFirebaseApiKey: document.getElementById('input-firebase-apikey'),
      btnSaveSettings: document.getElementById('btn-save-settings'),

      // Toast 容器
      toastContainer: document.getElementById('toast-container'),

      // 快捷語音喊話彈窗與聊天室語音開關
      quickShoutModal: document.getElementById('quick-shout-modal'),
      btnCloseQuickShout: document.getElementById('btn-close-quick-shout'),
      shoutTargetBar: document.getElementById('shout-target-bar'),
      shoutTargetLabel: document.getElementById('shout-target-label'),
      btnShoutResetAll: document.getElementById('btn-shout-reset-all'),
      btnToggleTts: document.getElementById('btn-toggle-tts'),
      ttsIcon: document.getElementById('tts-icon'),
      btnChatToggleTts: document.getElementById('btn-chat-toggle-tts'),
      chatTtsIcon: document.getElementById('chat-tts-icon'),
      chatTtsText: document.getElementById('chat-tts-text'),
      inputCustomShout: document.getElementById('input-custom-shout'),
      customShoutCharCount: document.getElementById('custom-shout-char-count'),
      btnSendCustomShout: document.getElementById('btn-send-custom-shout')
    };

    this.initBatteryListener();
    this.updateTtsUI(speechService.isTtsEnabled);
    this.updateCustomShoutCharCount();
    this.requestWakeLock();
  }

  setSelfRunnerId(id) {
    this.selfRunnerId = id;
  }

  /**
   * 切換頂部主視圖（即時地圖 / 聊天室），隱藏而非銷毀地圖以維持 GPS 與連線
   * @param {'map'|'chat'} view
   */
  setActiveView(view) {
    const isChat = view === 'chat';
    const isMap = !isChat;

    if (this.elements.viewLiveMap) {
      this.elements.viewLiveMap.classList.toggle('hidden', isChat);
    }
    if (this.elements.viewRoomChat) {
      this.elements.viewRoomChat.classList.toggle('hidden', !isChat);
      this.elements.viewRoomChat.classList.toggle('flex', isChat);
    }

    const activeNeutralDesktop = 'px-3 py-1.5 rounded-[8px] text-xs font-bold bg-[#23272F] text-[#F5F6F8] border border-[#363C47] flex items-center gap-1.5 whitespace-nowrap transition';
    const activeAccentDesktop = 'px-3 py-1.5 rounded-[8px] text-xs font-bold bg-[#FF5E1A] text-[#0B0C0E] border border-[#FF5E1A] flex items-center gap-1.5 whitespace-nowrap transition';
    const inactiveDesktop = 'px-3 py-1.5 rounded-[8px] text-xs font-semibold text-[#A4ABB8] hover:text-[#F5F6F8] border border-transparent flex items-center gap-1.5 whitespace-nowrap transition';

    if (this.elements.navTabMap) {
      this.elements.navTabMap.className = isMap ? activeNeutralDesktop : inactiveDesktop;
      this.elements.navTabMap.setAttribute('aria-pressed', String(isMap));
    }
    if (this.elements.navTabChat) {
      this.elements.navTabChat.className = isChat ? activeAccentDesktop : inactiveDesktop;
      this.elements.navTabChat.setAttribute('aria-pressed', String(isChat));
    }

    const activeNeutralMobile = 'h-10 px-2 rounded-[8px] text-xs font-bold bg-[#23272F] text-[#F5F6F8] border border-[#383F4B] flex items-center justify-center gap-1.5 whitespace-nowrap transition';
    const activeAccentMobile = 'h-10 px-2 rounded-[8px] text-xs font-bold bg-[#FF5E1A] text-[#0B0C0E] border border-[#FF5E1A] flex items-center justify-center gap-1.5 whitespace-nowrap transition';
    const inactiveMobile = 'h-10 px-2 rounded-[8px] text-xs font-semibold text-[#B0B7C3] border border-transparent flex items-center justify-center gap-1.5 whitespace-nowrap transition';

    if (this.elements.navTabMapMobile) {
      this.elements.navTabMapMobile.className = isMap ? activeNeutralMobile : inactiveMobile;
      this.elements.navTabMapMobile.setAttribute('aria-pressed', String(isMap));
    }
    if (this.elements.navTabChatMobile) {
      this.elements.navTabChatMobile.className = isChat ? activeAccentMobile : inactiveMobile;
      this.elements.navTabChatMobile.setAttribute('aria-pressed', String(isChat));
    }
  }

  /**
   * 設定模擬模式徽章顯示狀態
   */
  setDemoMode(isDemo, label = '模擬模式') {
    if (!this.elements.demoModeBadge) return;
    this.elements.demoModeBadge.textContent = label;
    this.elements.demoModeBadge.classList.toggle('hidden', !isDemo);
  }

  /**
   * 同步更新地圖「市區 / 衛星」圖層按鈕選中態與 aria-pressed
   */
  setMapTypeUI(type) {
    const isSat = type === 'satellite' || type === 'hybrid';
    if (this.elements.mapTypeSwitch) {
      this.elements.mapTypeSwitch.dataset.mapType = isSat ? 'satellite' : 'roadmap';
    }
    const activeCls = 'h-8 px-3 rounded-[7px] bg-[#F5F6F8] text-[#0B0C0E] font-extrabold transition';
    const inactiveCls = 'h-8 px-3 rounded-[7px] text-[#B0B7C3] hover:text-[#F5F6F8] font-semibold transition';

    if (this.elements.btnMapRoadmap) {
      this.elements.btnMapRoadmap.className = isSat ? inactiveCls : activeCls;
      this.elements.btnMapRoadmap.setAttribute('aria-pressed', String(!isSat));
    }
    if (this.elements.btnMapSatellite) {
      this.elements.btnMapSatellite.className = isSat ? activeCls : inactiveCls;
      this.elements.btnMapSatellite.setAttribute('aria-pressed', String(isSat));
    }
  }

  /**
   * 切換排行榜排序模式（里程 / 配速 / 時速）並立即重排與高亮對應主指標
   * @param {'distance'|'pace'|'speed'} mode
   */
  setSortMode(mode) {
    if (!['distance', 'pace', 'speed'].includes(mode)) return;
    this.sortMode = mode;

    const activeCls = 'h-9 sm:h-8 px-3 rounded-[7px] text-xs font-extrabold bg-[#FF5E1A] text-[#0B0C0E] transition whitespace-nowrap';
    const inactiveCls = 'h-9 sm:h-8 px-3 rounded-[7px] text-xs font-semibold text-[#B0B7C3] hover:text-[#F5F6F8] transition whitespace-nowrap';

    [
      { el: this.elements.btnSortDistance, key: 'distance' },
      { el: this.elements.btnSortPace, key: 'pace' },
      { el: this.elements.btnSortSpeed, key: 'speed' }
    ].forEach(({ el, key }) => {
      if (!el) return;
      const active = key === mode;
      el.className = active ? activeCls : inactiveCls;
      el.setAttribute('aria-pressed', String(active));
    });

    if (this.lastDashboardArgs) {
      const a = this.lastDashboardArgs;
      this.refreshDashboard(a.onFocusRunner, a.onKickRunner, a.isCaptain, a.captainId, a.onShoutRunner);
    }
  }

  /**
   * 設定目前地圖聚焦之跑友 ID 並立即更新卡片選中視覺回饋
   */
  setFocusedRunner(runnerId) {
    this.focusedRunnerId = runnerId || null;
    if (this.lastDashboardArgs) {
      const a = this.lastDashboardArgs;
      this.refreshDashboard(a.onFocusRunner, a.onKickRunner, a.isCaptain, a.captainId, a.onShoutRunner);
    }
  }

  /**
   * 輸入框錯誤短促視覺搖晃提示（1.2s 自動復原）
   */
  triggerInputError(inputEl) {
    if (!inputEl) return;
    inputEl.classList.remove('input-error-shake');
    void inputEl.offsetWidth;
    inputEl.classList.add('input-error-shake');
    if (inputEl._errTimer) clearTimeout(inputEl._errTimer);
    inputEl._errTimer = setTimeout(() => {
      inputEl.classList.remove('input-error-shake');
      inputEl._errTimer = null;
    }, 1200);
  }

  setWakelockPulseCallback(fn) {
    this.wakelockPulseCallback = typeof fn === 'function' ? fn : null;
  }

  /**
   * 取得運動階段與語意色票（動態邊框跟隨階段語意）
   */
  getRunningPhase(speedMps) {
    if (!speedMps || speedMps < 0.8) {
      return {
        text: '靜止休整',
        color: 'text-[#A4ABB8]',
        bg: 'bg-[#1C1F24]',
        border: 'border-[#303642]',
        dot: 'bg-[#707887]'
      };
    }
    const kmh = speedMps * 3.6;
    if (kmh < 8.0) {
      return {
        text: '輕鬆慢跑',
        color: 'text-[#22C55E]',
        bg: 'bg-[#22C55E]/10',
        border: 'border-[#22C55E]/35',
        dot: 'bg-[#22C55E]'
      };
    } else if (kmh < 13.5) {
      return {
        text: '節奏快跑',
        color: 'text-[#F59E0B]',
        bg: 'bg-[#F59E0B]/10',
        border: 'border-[#F59E0B]/35',
        dot: 'bg-[#F59E0B]'
      };
    } else {
      return {
        text: '間歇衝刺',
        color: 'text-[#FF7A40]',
        bg: 'bg-[#FF5E1A]/14',
        border: 'border-[#FF5E1A]/45',
        dot: 'bg-[#FF5E1A]'
      };
    }
  }

  /**
   * 輔助渲染角色徽章內容（純 SVG + 文字）
   */
  renderRoleBadgeContent(el, isCaptain) {
    if (!el) return;
    if (isCaptain) {
      el.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#F59E0B]/15 text-[#F59E0B] font-bold border border-[#F59E0B]/35 text-[11px]';
      el.replaceChildren(
        createSvgIcon('ic-captain', 'w-3 h-3'),
        document.createTextNode('隊長')
      );
    } else {
      el.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#23272F] text-[#A4ABB8] font-bold border border-[#363C47] text-[11px]';
      el.replaceChildren(
        createSvgIcon('ic-runner', 'w-3 h-3'),
        document.createTextNode('隊友')
      );
    }
  }

  /**
   * 更新自身即時動態條（瑞士水平遙測條）
   */
  updateSelfStrip(runnerData) {
    if (this.elements.stripRunnerName && runnerData.name) {
      this.elements.stripRunnerName.textContent = runnerData.name;
    }
    if (this.elements.stripRunnerAvatar && runnerData.avatar) {
      this.elements.stripRunnerAvatar.textContent = runnerData.avatar;
    }
    if (this.elements.roleBadge) {
      this.renderRoleBadgeContent(this.elements.roleBadge, !!runnerData.isCaptain);
    }

    const speed = runnerData.speed || 0;
    const speedKmh = (speed * 3.6).toFixed(1);
    const paceStr = formatPace(speed);
    const cleanPace = paceStr.replace(' /km', '');

    if (this.elements.stripPace) {
      this.elements.stripPace.textContent = cleanPace;
    }
    if (this.elements.chatLivePace) {
      this.elements.chatLivePace.textContent = cleanPace;
    }
    if (this.elements.stripSpeed) {
      this.elements.stripSpeed.textContent = `${speedKmh} km/h`;
    }

    if (this.elements.stripBatteryBadge) {
      const bat = batteryService.formatBattery(runnerData.battery);
      if (this.elements.stripBatteryIcon) {
        this.elements.stripBatteryIcon.replaceChildren(createSvgIcon(bat.symbolId, 'w-3.5 h-3.5'));
      }
      if (this.elements.stripBatteryText) {
        this.elements.stripBatteryText.textContent = bat.text;
      }
      this.elements.stripBatteryBadge.className = `inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-[6px] telemetry-num ${bat.badgeBg} ${bat.colorClass} border ${bat.badgeBorder}`;
    }

    const phase = this.getRunningPhase(speed);
    if (this.elements.stripRunningPhase) {
      this.elements.stripRunningPhase.className = `hidden sm:inline-flex px-2.5 py-0.5 rounded-full ${phase.bg} ${phase.color} border ${phase.border} text-[11px] font-semibold items-center gap-1.5`;
      this.elements.stripRunningPhase.replaceChildren(
        createSafeElement('span', { class: `w-1.5 h-1.5 rounded-full ${phase.dot}` }),
        document.createTextNode(phase.text)
      );
    }
  }

  /**
   * 更新房間 ID 與名稱顯示 (安全防護)
   */
  renderRoomDetails(roomId, roomName, hasPassword = false) {
    const displayName = roomName || '跑友即時小隊';
    if (this.elements.headerRoomDisplay) {
      this.elements.headerRoomDisplay.textContent = `${displayName} (${roomId})`;
    }
    if (this.elements.dashTeamTitle) {
      this.elements.dashTeamTitle.textContent = displayName;
    }
    if (this.elements.headerLockIcon) {
      this.elements.headerLockIcon.classList.toggle('hidden', !hasPassword);
    }
    if (this.elements.dashRoomId) this.elements.dashRoomId.textContent = roomId;
    if (this.elements.inviteRoomCode) this.elements.inviteRoomCode.textContent = roomId;
    if (this.elements.footerRoomId) this.elements.footerRoomId.textContent = `${displayName} · ${roomId}`;
  }

  renderRoomId(roomId) {
    this.renderRoomDetails(roomId, null, false);
  }

  /**
   * 更新使用者角色標籤 (隊長 / 隊友)
   */
  updateRole(isCaptain) {
    if (this.elements.roleBadge) {
      this.renderRoleBadgeContent(this.elements.roleBadge, isCaptain);
    }
    if (this.elements.captainBadge) {
      if (isCaptain) {
        this.elements.captainBadge.textContent = '你是隊長';
        this.elements.captainBadge.className = 'px-2 py-0.5 rounded-[6px] text-[10px] font-bold bg-[#F59E0B] text-[#0B0C0E]';
      } else {
        this.elements.captainBadge.textContent = '隊友';
        this.elements.captainBadge.className = 'px-2 py-0.5 rounded-[6px] text-[10px] font-semibold bg-[#23272F] text-[#A4ABB8] border border-[#363C47]';
      }
    }
    const dashPencil = document.getElementById('dash-team-title-pencil');
    if (dashPencil) {
      dashPencil.replaceChildren(
        createSvgIcon(isCaptain ? 'ic-edit' : 'ic-lock', isCaptain ? 'w-3.5 h-3.5 text-[#A4ABB8]' : 'w-3.5 h-3.5 text-[#F59E0B]')
      );
    }
  }

  upsertRunner(runnerId, runnerData, onFocusRunner, onKickRunner = null, isCaptain = false, captainId = null, onShoutRunner = null) {
    this.cachedRunners.set(runnerId, runnerData);
    this.refreshDashboard(onFocusRunner, onKickRunner, isCaptain, captainId, onShoutRunner);
  }

  removeRunner(runnerId, onFocusRunner, onKickRunner = null, isCaptain = false, captainId = null, onShoutRunner = null) {
    this.cachedRunners.delete(runnerId);
    this.refreshDashboard(onFocusRunner, onKickRunner, isCaptain, captainId, onShoutRunner);
  }

  clearRunners(keepSelf = false) {
    if (keepSelf && this.selfRunnerId && this.cachedRunners.has(this.selfRunnerId)) {
      const selfData = this.cachedRunners.get(this.selfRunnerId);
      this.cachedRunners.clear();
      this.cachedRunners.set(this.selfRunnerId, selfData);
    } else {
      this.cachedRunners.clear();
    }
  }

  /**
   * 刷新排行榜與三大統計數據卡片 (安全 DOM 渲染 + 里程/配速/時速三段排序 + 聚焦高亮 + 單人邊界引導)
   */
  refreshDashboard(onFocusRunner, onKickRunner = null, isCaptain = false, captainId = null, onShoutRunner = null) {
    this.lastDashboardArgs = { onFocusRunner, onKickRunner, isCaptain, captainId, onShoutRunner };

    const list = Array.from(this.cachedRunners.entries());
    const totalCount = list.length;
    const onlineCount = list.filter(([_, r]) => r.isOnline !== false).length;

    if (this.elements.statRealCount) this.elements.statRealCount.textContent = totalCount.toString();
    if (this.elements.statOnlineCount) this.elements.statOnlineCount.textContent = onlineCount.toString();
    if (this.elements.teamRealCount) this.elements.teamRealCount.textContent = totalCount.toString();
    if (this.elements.dashRealCount) this.elements.dashRealCount.textContent = totalCount.toString();
    if (this.elements.dashOnlineCount) this.elements.dashOnlineCount.textContent = onlineCount.toString();
    if (this.elements.mapRunnerRatio) this.elements.mapRunnerRatio.textContent = `${onlineCount} / 10`;
    if (this.elements.statOnlineNum) this.elements.statOnlineNum.textContent = onlineCount.toString();
    if (this.elements.btnFitCount) this.elements.btnFitCount.textContent = onlineCount.toString();
    if (this.elements.statActiveRunners) this.elements.statActiveRunners.textContent = `${onlineCount} 人`;

    let teamDist = 0;
    list.forEach(([_, r]) => {
      const d = Number(r.totalDistanceMeters);
      if (Number.isFinite(d) && d > 0) teamDist += d;
    });
    const teamKm = (teamDist / 1000).toFixed(1);
    if (this.elements.statTeamDistance) {
      this.elements.statTeamDistance.textContent = `${teamKm} km`;
    }

    // 單人 1/10 在線邊界引導條
    if (this.elements.leaderboardSoloHint) {
      const showSoloHint = totalCount === 1 && onlineCount === 1;
      this.elements.leaderboardSoloHint.classList.toggle('hidden', !showSoloHint);
    }

    const container = this.elements.leaderboardContainer;
    if (!container) return;

    container.replaceChildren();

    if (list.length === 0) {
      const empty = createSafeElement('div', { class: 'text-center py-6 text-[#8B94A5] text-xs' }, '尚未有跑友加入小隊');
      container.appendChild(empty);
      return;
    }

    // 依目前 sortMode 嚴格排序（配速/時速排序時，靜止 speed < 0.5 或離線者一律置底）
    const isMovingValid = (r) => r.isOnline !== false && Number.isFinite(Number(r.speed)) && Number(r.speed) >= 0.5;
    list.sort((a, b) => {
      const rA = a[1];
      const rB = b[1];
      const onlineA = rA.isOnline !== false ? 1 : 0;
      const onlineB = rB.isOnline !== false ? 1 : 0;

      if (this.sortMode === 'pace' || this.sortMode === 'speed') {
        const validA = isMovingValid(rA) ? 1 : 0;
        const validB = isMovingValid(rB) ? 1 : 0;
        if (validA !== validB) return validB - validA;
        if (validA === 1) {
          const diffSpeed = Number(rB.speed) - Number(rA.speed);
          if (Math.abs(diffSpeed) > 0.001) return diffSpeed;
        }
        if (onlineA !== onlineB) return onlineB - onlineA;
        return (Number(rB.totalDistanceMeters) || 0) - (Number(rA.totalDistanceMeters) || 0);
      }

      // 預設 distance 排序：里程由高到低（同里程在線與自己優先）
      const distDiff = (Number(rB.totalDistanceMeters) || 0) - (Number(rA.totalDistanceMeters) || 0);
      if (Math.abs(distDiff) > 0.1) return distDiff;
      if (onlineA !== onlineB) return onlineB - onlineA;
      if (a[0] === this.selfRunnerId) return -1;
      if (b[0] === this.selfRunnerId) return 1;
      return 0;
    });

    list.forEach(([id, runner], idx) => {
      const isSelf = id === this.selfRunnerId;
      const isFocused = id === this.focusedRunnerId;
      const isThisRunnerCaptain = captainId ? (id === captainId) : !!runner.isCaptain;
      const isOnline = runner.isOnline !== false;
      const speed = Number.isFinite(Number(runner.speed)) ? Number(runner.speed) : 0;
      const kmh = (speed * 3.6).toFixed(1);
      const pace = isOnline ? formatPace(speed).replace(' /km', '') : `--'--"`;
      const distKm = ((Number(runner.totalDistanceMeters) || 0) / 1000).toFixed(1);
      const bat = batteryService.formatBattery(runner.battery);
      const runnerColor = runner.color || '#FF5E1A';
      const rankLabel = String(idx + 1).padStart(2, '0');

      let roleBadge;
      if (isSelf) {
        if (isThisRunnerCaptain) {
          roleBadge = createSafeElement(
            'span',
            { class: 'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/35 rounded-[4px]' },
            [createSvgIcon('ic-captain', 'w-2.5 h-2.5'), document.createTextNode('隊長 (我)')]
          );
        } else {
          roleBadge = createSafeElement(
            'span',
            { class: 'inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 bg-[#FF5E1A]/14 text-[#FF7A40] border border-[#FF5E1A]/40 rounded-[4px]' },
            [createSvgIcon('ic-runner', 'w-2.5 h-2.5'), document.createTextNode('隊友 (我)')]
          );
        }
      } else {
        if (isThisRunnerCaptain) {
          roleBadge = createSafeElement(
            'span',
            { class: 'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 bg-[#F59E0B]/15 text-[#FBBF24] border border-[#F59E0B]/35 rounded-[4px]' },
            [createSvgIcon('ic-captain', 'w-2.5 h-2.5'), document.createTextNode('隊長')]
          );
        } else {
          roleBadge = createSafeElement(
            'span',
            { class: 'text-[10px] font-medium px-1.5 py-0.5 bg-[#23272F] text-[#B0B7C3] border border-[#383F4B] rounded-[4px]' },
            isOnline ? '隊友' : '離線'
          );
        }
      }

      const focusBadge = isFocused
        ? createSafeElement(
            'span',
            { class: 'inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 bg-[#FF5E1A]/15 text-[#FF7A40] border border-[#FF5E1A]/45 rounded-[4px]' },
            [createSvgIcon('ic-crosshair', 'w-2.5 h-2.5'), document.createTextNode('聚焦中')]
          )
        : null;

      // 依目前排序模式動態突顯右側主指標
      let primaryMetric = `${distKm} km`;
      let secondaryMetric = `${pace} · ${kmh} km/h`;
      if (this.sortMode === 'pace') {
        primaryMetric = pace;
        secondaryMetric = `${distKm} km · ${kmh} km/h`;
      } else if (this.sortMode === 'speed') {
        primaryMetric = `${kmh} km/h`;
        secondaryMetric = `${pace} · ${distKm} km`;
      }

      const baseCardCls = isFocused
        ? 'runner-card is-focused p-3 rounded-[12px] border transition flex items-center justify-between gap-2.5 cursor-pointer'
        : isSelf
          ? 'runner-card p-3 rounded-[12px] border transition flex items-center justify-between gap-2.5 cursor-pointer bg-[#1C1F24] border-[#FF5E1A]/55 border-l-[3px] border-l-[#FF5E1A]'
          : isOnline
            ? 'runner-card p-3 rounded-[12px] border transition flex items-center justify-between gap-2.5 cursor-pointer bg-[#181B20] border-[#262A32] hover:border-[#383F4B]'
            : 'runner-card p-3 rounded-[12px] border transition flex items-center justify-between gap-2.5 cursor-pointer bg-[#121418] border-[#1F232A] opacity-60';

      const card = createSafeElement('div', {
        class: baseCardCls,
        'data-runner-id': id,
        'data-focused': String(isFocused)
      }, [
        createSafeElement('div', { class: 'flex items-center gap-2.5 min-w-0 flex-1' }, [
          createSafeElement('span', { class: 'text-[11px] telemetry-num font-bold text-[#8B94A5] w-5 text-center flex-shrink-0' }, rankLabel),

          createSafeElement('div', {
            class: 'w-9 h-9 rounded-[10px] flex items-center justify-center text-base relative flex-shrink-0',
            style: { backgroundColor: `${runnerColor}18`, border: `1.5px solid ${runnerColor}` }
          }, [
            createSafeElement('span', {}, runner.avatar || '🏃‍♂️'),
            createSafeElement('span', {
              class: `absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#141619] ${
                isOnline ? 'bg-[#22C55E]' : 'bg-[#8B94A5]'
              }`
            })
          ]),

          createSafeElement('div', { class: 'min-w-0' }, [
            createSafeElement('div', { class: 'flex items-center gap-1.5 flex-wrap' }, [
              createSafeElement('span', { class: 'font-bold text-[#F5F6F8] text-xs truncate max-w-[130px] sm:max-w-[180px]' }, runner.name || '熱血跑友'),
              roleBadge,
              focusBadge
            ].filter(Boolean)),
            createSafeElement('div', { class: 'flex items-center gap-2 text-[11px] text-[#B0B7C3] mt-1 flex-wrap' }, [
              createSafeElement('span', { class: 'telemetry-num font-medium text-[#B0B7C3] inline-flex items-center gap-1' }, [
                createSafeElement('span', { class: `w-1.5 h-1.5 rounded-full ${isOnline ? 'bg-[#22C55E]' : 'bg-[#8B94A5]'}` }),
                document.createTextNode(isOnline ? `${kmh} km/h` : '離線')
              ]),
              createSafeElement('span', {
                class: `inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] telemetry-num text-[10px] ${bat.badgeBg} ${bat.colorClass} border ${bat.badgeBorder}`
              }, [
                createSvgIcon(bat.symbolId, 'w-3 h-3'),
                createSafeElement('span', {}, bat.text)
              ])
            ])
          ])
        ]),

        createSafeElement('div', { class: 'text-right flex-shrink-0' }, [
          createSafeElement('div', { class: 'telemetry-num text-[15px] font-extrabold text-[#FF7A40] leading-tight' }, primaryMetric),
          createSafeElement('div', { class: 'telemetry-num text-[10px] text-[#8B94A5] mt-0.5' }, secondaryMetric)
        ]),

        !isSelf
          ? createSafeElement('button', {
              type: 'button',
              class: 'h-9 px-2.5 text-[11px] font-semibold rounded-[8px] bg-[#23272F] hover:bg-[#2C313B] text-[#E2E6ED] border border-[#383F4B] transition flex items-center gap-1 active:scale-95 flex-shrink-0',
              title: '對此跑友快捷喊話',
              'aria-label': `對 ${runner.name || '跑友'} 快捷喊話`
            }, [
              createSvgIcon('ic-megaphone', 'w-3.5 h-3.5 text-[#FF7A40]'),
              createSafeElement('span', { class: 'hidden sm:inline' }, '喊話')
            ])
          : null,

        isCaptain && !isSelf
          ? createSafeElement('button', {
              type: 'button',
              class: 'h-9 px-2.5 text-[11px] font-semibold rounded-[8px] bg-[#EF4444]/12 hover:bg-[#EF4444]/22 text-[#F87171] border border-[#EF4444]/40 transition flex items-center gap-1 active:scale-95 flex-shrink-0',
              title: '將此跑友移出小隊',
              'aria-label': `將 ${runner.name || '跑友'} 移出小隊`
            }, [
              createSvgIcon('ic-x', 'w-3.5 h-3.5'),
              createSafeElement('span', { class: 'hidden sm:inline' }, '移出')
            ])
          : null
      ].filter(Boolean));

      if (!isSelf) {
        const shoutBtn = card.querySelector('button[title="對此跑友快捷喊話"]');
        if (shoutBtn && typeof onShoutRunner === 'function') {
          shoutBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            onShoutRunner(id, runner);
          });
        }
      }

      if (isCaptain && !isSelf) {
        const kickBtn = card.querySelector('button[title="將此跑友移出小隊"]');
        if (kickBtn && typeof onKickRunner === 'function') {
          kickBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            onKickRunner(id, runner);
          });
        }
      }

      card.addEventListener('click', () => {
        if (typeof onFocusRunner === 'function') {
          onFocusRunner(id, runner);
        }
      });

      container.appendChild(card);
    });
  }

  /**
   * 顯示 QR Code 邀請彈窗
   */
  openInviteModal(roomUrl, roomId, roomName = '跑友即時小隊', password = null) {
    if (!this.elements.inviteModal) return;

    this.elements.inviteModal.classList.remove('hidden');
    if (this.elements.inviteRoomCode) {
      this.elements.inviteRoomCode.textContent = roomId;
    }
    if (this.elements.inviteRoomNameDisplay) {
      this.elements.inviteRoomNameDisplay.textContent = roomName;
    }
    if (this.elements.inviteRoomPwdDisplay) {
      if (password) {
        this.elements.inviteRoomPwdDisplay.textContent = password;
        this.elements.inviteRoomPwdDisplay.className = 'text-xs telemetry-num font-bold text-[#F59E0B] bg-[#F59E0B]/12 px-2 py-0.5 rounded-[6px] border border-[#F59E0B]/35 tracking-wider';
      } else {
        this.elements.inviteRoomPwdDisplay.textContent = '無密碼 (公開)';
        this.elements.inviteRoomPwdDisplay.className = 'text-xs text-[#A4ABB8] bg-[#23272F] px-2 py-0.5 rounded-[6px] border border-[#303642]';
      }
    }

    if (this.elements.qrcodeContainer && window.QRCode) {
      this.elements.qrcodeContainer.replaceChildren();
      try {
        new QRCode(this.elements.qrcodeContainer, {
          text: roomUrl,
          width: 170,
          height: 170,
          colorDark: '#0B0C0E',
          colorLight: '#FFFFFF',
          correctLevel: QRCode.CorrectLevel.M
        });
      } catch (err) {
        console.warn('[UI] QR Code 生成異常:', err);
      }
    }
  }

  openPasswordModal(roomName, onConfirm, onCancel) {
    if (!this.elements.passwordModal) return;
    this.elements.passwordModal.classList.remove('hidden');
    if (this.elements.pwdModalRoomName) {
      this.elements.pwdModalRoomName.textContent = `小隊：${roomName || '跑友即時小隊'}`;
    }
    if (this.elements.pwdErrorMsg) {
      this.elements.pwdErrorMsg.classList.add('hidden');
    }

    const submitPwd = () => {
      const pwd = this.elements.inputVerifyPassword ? this.elements.inputVerifyPassword.value.trim() : '';
      if (!pwd) {
        this.showPasswordError('請輸入 4–12 位入隊密碼');
        return;
      }
      onConfirm(pwd);
    };

    if (this.elements.inputVerifyPassword) {
      const newInput = this.elements.inputVerifyPassword.cloneNode(true);
      this.elements.inputVerifyPassword.parentNode.replaceChild(newInput, this.elements.inputVerifyPassword);
      this.elements.inputVerifyPassword = newInput;
      this.elements.inputVerifyPassword.value = '';
      this.elements.inputVerifyPassword.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submitPwd();
        }
      });
      this.elements.inputVerifyPassword.focus();
    }

    const newBtn = this.elements.btnConfirmVerifyPwd.cloneNode(true);
    this.elements.btnConfirmVerifyPwd.parentNode.replaceChild(newBtn, this.elements.btnConfirmVerifyPwd);
    this.elements.btnConfirmVerifyPwd = newBtn;
    this.elements.btnConfirmVerifyPwd.addEventListener('click', submitPwd);

    const cancelBtn = this.elements.btnCancelVerifyPwd.cloneNode(true);
    this.elements.btnCancelVerifyPwd.parentNode.replaceChild(cancelBtn, this.elements.btnCancelVerifyPwd);
    this.elements.btnCancelVerifyPwd = cancelBtn;
    this.elements.btnCancelVerifyPwd.addEventListener('click', () => {
      this.closePasswordModal();
      if (onCancel) onCancel();
    });
  }

  showPasswordError(msg = '密碼錯誤，請重新確認小隊密碼') {
    if (this.elements.pwdErrorText) {
      this.elements.pwdErrorText.textContent = msg;
    } else if (this.elements.pwdErrorMsg) {
      this.elements.pwdErrorMsg.textContent = msg;
    }
    if (this.elements.pwdErrorMsg) {
      this.elements.pwdErrorMsg.classList.remove('hidden');
    }
    if (this.elements.inputVerifyPassword) {
      this.triggerInputError(this.elements.inputVerifyPassword);
      this.elements.inputVerifyPassword.focus();
      this.elements.inputVerifyPassword.select();
    }
  }

  closePasswordModal() {
    if (this.elements.passwordModal) {
      this.elements.passwordModal.classList.add('hidden');
    }
  }

  closeInviteModal() {
    if (this.elements.inviteModal) {
      this.elements.inviteModal.classList.add('hidden');
    }
  }

  openQuickShoutModal(targetRunner = null, onResetTarget = null) {
    if (!this.elements.quickShoutModal) return;
    this.elements.quickShoutModal.classList.remove('hidden');
    this.updateTtsUI(speechService.isTtsEnabled);

    if (this.elements.shoutTargetBar && this.elements.shoutTargetLabel) {
      if (targetRunner && targetRunner.name) {
        this.elements.shoutTargetLabel.textContent = `喊話對象：${targetRunner.name}`;
        this.elements.shoutTargetBar.classList.remove('hidden');
      } else {
        this.elements.shoutTargetLabel.textContent = '喊話對象：全隊';
        this.elements.shoutTargetBar.classList.add('hidden');
      }
    }

    if (this.elements.btnShoutResetAll) {
      const resetClone = this.elements.btnShoutResetAll.cloneNode(true);
      this.elements.btnShoutResetAll.parentNode.replaceChild(resetClone, this.elements.btnShoutResetAll);
      this.elements.btnShoutResetAll = resetClone;
      this.elements.btnShoutResetAll.addEventListener('click', () => {
        if (this.elements.shoutTargetBar) this.elements.shoutTargetBar.classList.add('hidden');
        if (this.elements.inputCustomShout) {
          this.elements.inputCustomShout.placeholder = '例如：前面超商買水等你們';
        }
        if (typeof onResetTarget === 'function') onResetTarget();
      });
    }

    if (this.elements.inputCustomShout) {
      this.elements.inputCustomShout.value = '';
      if (targetRunner && targetRunner.name) {
        this.elements.inputCustomShout.placeholder = `對 ${targetRunner.name} 說點什麼...`;
      } else {
        this.elements.inputCustomShout.placeholder = '例如：前面超商買水等你們';
      }
      this.updateCustomShoutCharCount();
      this.elements.inputCustomShout.focus();
    }
  }

  updateCustomShoutCharCount() {
    if (!this.elements.customShoutCharCount || !this.elements.inputCustomShout) return;
    const len = this.elements.inputCustomShout.value.length;
    this.elements.customShoutCharCount.textContent = `${len} / 50`;
    if (len >= 50) {
      this.elements.customShoutCharCount.className = 'telemetry-num text-[10px] font-bold text-[#F87171]';
    } else if (len >= 42) {
      this.elements.customShoutCharCount.className = 'telemetry-num text-[10px] font-bold text-[#FBBF24]';
    } else {
      this.elements.customShoutCharCount.className = 'telemetry-num text-[10px] text-[#8B94A5]';
    }
  }

  closeQuickShoutModal() {
    if (this.elements.quickShoutModal) {
      this.elements.quickShoutModal.classList.add('hidden');
    }
  }

  /**
   * 同步語音開關 UI（快捷喊話彈窗 + 聊天室分頁頂部雙向一致）
   */
  updateTtsUI(isOn) {
    if (this.elements.btnToggleTts) {
      this.elements.btnToggleTts.setAttribute('aria-pressed', String(isOn));
      if (isOn) {
        this.elements.btnToggleTts.textContent = '已開啟';
        this.elements.btnToggleTts.className = 'h-8 text-[11px] font-bold px-2.5 rounded-[8px] bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/40 hover:bg-[#22C55E]/25 transition';
      } else {
        this.elements.btnToggleTts.textContent = '已靜音';
        this.elements.btnToggleTts.className = 'h-8 text-[11px] font-bold px-2.5 rounded-[8px] bg-[#23272F] text-[#B0B7C3] border border-[#383F4B] hover:bg-[#2C313B] transition';
      }
    }
    if (this.elements.ttsIcon) {
      this.elements.ttsIcon.replaceChildren(
        createSvgIcon(isOn ? 'ic-volume-on' : 'ic-volume-off', isOn ? 'w-4 h-4 text-[#4ADE80]' : 'w-4 h-4 text-[#8B94A5]')
      );
    }

    if (this.elements.btnChatToggleTts) {
      this.elements.btnChatToggleTts.setAttribute('aria-pressed', String(isOn));
      this.elements.btnChatToggleTts.className = isOn
        ? 'h-8 px-2.5 rounded-[8px] text-[11px] font-bold bg-[#22C55E]/15 text-[#4ADE80] border border-[#22C55E]/40 hover:bg-[#22C55E]/25 inline-flex items-center gap-1 transition active:scale-95 whitespace-nowrap'
        : 'h-8 px-2.5 rounded-[8px] text-[11px] font-semibold bg-[#1C1F24] text-[#B0B7C3] border border-[#383F4B] hover:bg-[#23272F] inline-flex items-center gap-1 transition active:scale-95 whitespace-nowrap';
    }
    if (this.elements.chatTtsIcon) {
      this.elements.chatTtsIcon.replaceChildren(
        createSvgIcon(isOn ? 'ic-volume-on' : 'ic-volume-off', 'w-3.5 h-3.5')
      );
    }
    if (this.elements.chatTtsText) {
      this.elements.chatTtsText.textContent = isOn ? '語音開' : '已靜音';
    }
  }

  /**
   * 口袋黑屏模式切換（鎖定 body 滾動，防止誤觸底層元件）
   */
  togglePocketMode(enable = null) {
    const el = this.elements.pocketBlackScreen;
    if (!el) return;

    const isActive = el.classList.contains('active') && !el.classList.contains('hidden');
    const targetState = enable !== null ? enable : !isActive;

    if (targetState) {
      el.classList.remove('hidden');
      el.classList.add('active');
      document.body.style.overflow = 'hidden';
      if (this.elements.pocketWakeHint) {
        this.elements.pocketWakeHint.classList.remove('is-first-tap');
        this.elements.pocketWakeHint.textContent = '連點兩下螢幕任意處喚醒';
      }
      this.showToast('已進入 OLED 口袋省電黑屏（連點兩下任意處喚醒）', 'info');
    } else {
      el.classList.remove('active');
      el.classList.add('hidden');
      document.body.style.overflow = '';
      if (this.pocketHintTimer) {
        clearTimeout(this.pocketHintTimer);
        this.pocketHintTimer = null;
      }
      if (this.elements.pocketWakeHint) {
        this.elements.pocketWakeHint.classList.remove('is-first-tap');
        this.elements.pocketWakeHint.textContent = '連點兩下螢幕任意處喚醒';
      }
      this.showToast('已解除口袋省電黑屏', 'info');
    }
  }

  /**
   * 口袋黑屏單擊微提示：僅亮微橘外框 850ms，不閃白底不解鎖
   */
  triggerPocketSingleTapHint() {
    const hint = this.elements.pocketWakeHint;
    if (!hint) return;
    hint.textContent = '再點一下立即喚醒';
    hint.classList.add('is-first-tap');
    if (this.pocketHintTimer) clearTimeout(this.pocketHintTimer);
    this.pocketHintTimer = setTimeout(() => {
      hint.classList.remove('is-first-tap');
      hint.textContent = '連點兩下螢幕任意處喚醒';
      this.pocketHintTimer = null;
    }, 850);
  }

  /**
   * 同步更新關屏背景定位開關 UI（三處同步 + 啟動綠 / 關閉紅 + aria-pressed）
   */
  updateWakelockSwitchUI(isOn) {
    this.isWakelockActive = !!isOn;
    const tracks = [
      this.elements.wakelockSwitchTrack,
      this.elements.wakelockSwitchTrackMobile,
      this.elements.wakelockSwitchTrackSettings
    ].filter(Boolean);

    tracks.forEach((track) => {
      track.classList.toggle('is-on', isOn);
      track.classList.toggle('is-off', !isOn);
    });

    if (this.elements.btnToggleWakelock) {
      this.elements.btnToggleWakelock.setAttribute('aria-pressed', String(isOn));
      this.elements.btnToggleWakelock.className = isOn
        ? 'px-2.5 h-10 rounded-[10px] bg-[#1C1F24] hover:bg-[#23272F] border border-[#22C55E]/55 text-[#4ADE80] font-semibold text-xs flex items-center gap-2 transition active:scale-95'
        : 'px-2.5 h-10 rounded-[10px] bg-[#1C1F24] hover:bg-[#23272F] border border-[#EF4444]/55 text-[#F87171] font-semibold text-xs flex items-center gap-2 transition active:scale-95';
    }

    if (this.elements.btnToggleWakelockMobile) {
      this.elements.btnToggleWakelockMobile.setAttribute('aria-pressed', String(isOn));
      this.elements.btnToggleWakelockMobile.className = isOn
        ? 'h-10 px-2 rounded-[10px] bg-[#1C1F24] border border-[#22C55E]/55 text-[#4ADE80] flex items-center gap-1.5 transition active:scale-95'
        : 'h-10 px-2 rounded-[10px] bg-[#1C1F24] border border-[#EF4444]/55 text-[#F87171] flex items-center gap-1.5 transition active:scale-95';
    }

    if (this.elements.btnSettingsToggleWakelock) {
      this.elements.btnSettingsToggleWakelock.setAttribute('aria-pressed', String(isOn));
    }

    if (this.elements.wakelockBtnText) {
      this.elements.wakelockBtnText.textContent = isOn ? '關屏定位: 開' : '關屏定位: 關';
    }

    if (this.elements.settingsWakelockStatusText) {
      this.elements.settingsWakelockStatusText.textContent = isOn ? '已啟動 (綠)' : '已關閉 (紅)';
      this.elements.settingsWakelockStatusText.className = isOn
        ? 'text-[11px] font-bold text-[#4ADE80] bg-[#22C55E]/12 px-2 py-0.5 rounded-[6px] border border-[#22C55E]/40'
        : 'text-[11px] font-bold text-[#F87171] bg-[#EF4444]/12 px-2 py-0.5 rounded-[6px] border border-[#EF4444]/45';
    }
  }

  async requestWakeLock(opSeq = null) {
    const expectedSeq = opSeq !== null ? opSeq : this.wakelockOpSeq;
    if ('wakeLock' in navigator) {
      try {
        const lock = await navigator.wakeLock.request('screen');
        if (!this.isWakelockActive || expectedSeq !== this.wakelockOpSeq) {
          lock.release().catch(() => {});
          return;
        }
        this.wakeLock = lock;
        this.updateWakelockSwitchUI(true);
        lock.addEventListener('release', () => {
          if (this.wakeLock === lock) {
            this.wakeLock = null;
            if (!this.isWakelockActive && !backgroundTrackingService.isActive) {
              this.updateWakelockSwitchUI(false);
            }
          }
        });
      } catch (err) {
        console.warn('[WakeLock] 螢幕保持喚醒未被允許:', err);
      }
    }
  }

  toggleWakeLock() {
    const seq = ++this.wakelockOpSeq;
    const isCurrentlyActive = this.isWakelockActive;

    const btns = [
      this.elements.btnToggleWakelock,
      this.elements.btnToggleWakelockMobile,
      this.elements.btnSettingsToggleWakelock
    ].filter(Boolean);
    btns.forEach((b) => { b.dataset.busy = 'true'; });
    setTimeout(() => {
      if (this.wakelockOpSeq === seq) {
        btns.forEach((b) => { delete b.dataset.busy; });
      }
    }, 200);

    if (isCurrentlyActive) {
      this.isWakelockActive = false;
      const lock = this.wakeLock;
      this.wakeLock = null;
      if (lock) {
        lock.release().catch(() => {});
      }
      backgroundTrackingService.stop();
      this.updateWakelockSwitchUI(false);
      this.showToast('關屏背景定位已關閉', 'warning');
    } else {
      this.isWakelockActive = true;
      this.updateWakelockSwitchUI(true);
      this.requestWakeLock(seq);
      backgroundTrackingService.start(this.wakelockPulseCallback).then(() => {
        if (seq !== this.wakelockOpSeq || !this.isWakelockActive) {
          backgroundTrackingService.stop();
        }
      }).catch(() => {});
      this.showToast('關屏背景定位已啟動，鎖屏後仍會持續回傳座標', 'success');
    }
  }

  async initBatteryListener() {
    await batteryService.init();
    this.batteryLevel = batteryService.level;
    batteryService.onChange((info) => {
      this.batteryLevel = info.level;
    });
  }

  getBatteryLevel() {
    return batteryService.level;
  }

  /**
   * 顯示高對比專業 Toast（左側 3px 語意狀態條 + 線形 SVG 圖示，無毛玻璃無 Emoji）
   */
  showToast(message, type = 'info') {
    if (!this.elements.toastContainer) return;

    const styles = {
      info: {
        border: 'border-l-[#FF5E1A]',
        icon: 'ic-info',
        iconColor: 'text-[#FF7A40]'
      },
      success: {
        border: 'border-l-[#22C55E]',
        icon: 'ic-check',
        iconColor: 'text-[#22C55E]'
      },
      warning: {
        border: 'border-l-[#F59E0B]',
        icon: 'ic-alert-triangle',
        iconColor: 'text-[#F59E0B]'
      },
      error: {
        border: 'border-l-[#EF4444]',
        icon: 'ic-sos',
        iconColor: 'text-[#EF4444]'
      }
    };

    const cfg = styles[type] || styles.info;

    const toast = createSafeElement(
      'div',
      {
        class: `flex items-center gap-2.5 px-3.5 py-2.5 rounded-[10px] bg-[#1C1F24] border border-[#363C47] border-l-[3px] ${cfg.border} text-[#F5F6F8] shadow-[0_8px_24px_rgba(0,0,0,0.48)] text-xs font-semibold transition-all duration-200 transform translate-y-2 opacity-0`
      },
      [
        createSvgIcon(cfg.icon, `w-4 h-4 ${cfg.iconColor}`),
        createSafeElement('span', { class: 'leading-snug' }, message)
      ]
    );

    this.elements.toastContainer.appendChild(toast);

    requestAnimationFrame(() => {
      toast.classList.remove('translate-y-2', 'opacity-0');
    });

    setTimeout(() => {
      toast.classList.add('opacity-0', 'translate-y-2');
      setTimeout(() => {
        if (toast.parentNode) toast.parentNode.removeChild(toast);
      }, 250);
    }, 3200);
  }

  openNicknameModal(currentName, currentAvatar, currentColor) {
    if (!this.elements.nicknameModal) return;
    this.elements.nicknameModal.classList.remove('hidden');
    const savedName = currentName || localStorage.getItem('runner_gps_saved_nickname') || '熱血跑友';
    if (this.elements.inputCustomNickname) {
      this.elements.inputCustomNickname.value = savedName;
      this.elements.inputCustomNickname.focus();
      this.elements.inputCustomNickname.select();
    }
    const savedAvatar = currentAvatar || localStorage.getItem('runner_gps_saved_avatar');
    if (this.elements.nicknameAvatarSelector && savedAvatar) {
      this.elements.nicknameAvatarSelector.querySelectorAll('.avatar-opt').forEach((b) => {
        if (b.dataset.avatar === savedAvatar) {
          b.classList.remove('border-transparent');
          b.classList.add(...AVATAR_ACTIVE_CLASSES);
        } else {
          b.classList.remove(...AVATAR_ACTIVE_CLASSES);
          b.classList.add('border-transparent');
        }
      });
    }
    const savedColor = currentColor || localStorage.getItem('runner_gps_saved_color');
    if (this.elements.nicknameColorSelector && savedColor) {
      this.elements.nicknameColorSelector.querySelectorAll('.color-opt').forEach((b) => {
        if (b.dataset.color && b.dataset.color.toLowerCase() === savedColor.toLowerCase()) {
          b.classList.add(...COLOR_ACTIVE_CLASSES);
        } else {
          b.classList.remove(...COLOR_ACTIVE_CLASSES);
        }
      });
    }
  }

  closeNicknameModal() {
    if (this.elements.nicknameModal) {
      this.elements.nicknameModal.classList.add('hidden');
    }
  }

  openCaptainSettingsModal(roomName, roomCode, roomPwd, runnerProfile = null, isCaptain = false) {
    if (!this.elements.captainSettingsModal) return;
    this.elements.captainSettingsModal.classList.remove('hidden');

    const amICaptain = isCaptain || !!runnerProfile?.isCaptain;

    const disableClasses = ['opacity-60', 'cursor-not-allowed'];

    if (this.elements.inputCaptainTeamName) {
      this.elements.inputCaptainTeamName.value = roomName || '跑友即時小隊';
      this.elements.inputCaptainTeamName.disabled = !amICaptain;
      this.elements.inputCaptainTeamName.classList.toggle('opacity-60', !amICaptain);
      this.elements.inputCaptainTeamName.classList.toggle('cursor-not-allowed', !amICaptain);
    }

    if (this.elements.inputCaptainTeamCode) {
      this.elements.inputCaptainTeamCode.value = roomCode || 'RUN-888';
      this.elements.inputCaptainTeamCode.disabled = !amICaptain;
      disableClasses.forEach((cls) => this.elements.inputCaptainTeamCode.classList.toggle(cls, !amICaptain));
    }

    if (this.elements.inputCaptainTeamPwd) {
      this.elements.inputCaptainTeamPwd.value = roomPwd || '';
      this.elements.inputCaptainTeamPwd.disabled = !amICaptain;
      disableClasses.forEach((cls) => this.elements.inputCaptainTeamPwd.classList.toggle(cls, !amICaptain));
    }

    if (this.elements.btnCaptainClearPwd) {
      this.elements.btnCaptainClearPwd.classList.toggle('hidden', !amICaptain);
    }
    if (this.elements.btnSaveCaptainSettings) {
      this.elements.btnSaveCaptainSettings.classList.toggle('hidden', !amICaptain);
    }
    if (this.elements.settingsTeamTeammateNotice) {
      this.elements.settingsTeamTeammateNotice.classList.toggle('hidden', amICaptain);
    }

    if (this.elements.settingsTeamPermBadge) {
      if (amICaptain) {
        this.elements.settingsTeamPermBadge.className = 'inline-flex items-center gap-1 text-[10px] text-[#F59E0B] bg-[#F59E0B]/15 px-2 py-0.5 rounded-[6px] font-semibold ml-auto border border-[#F59E0B]/35';
        this.elements.settingsTeamPermBadge.replaceChildren(
          createSvgIcon('ic-captain', 'w-3 h-3'),
          document.createTextNode('隊長權限')
        );
      } else {
        this.elements.settingsTeamPermBadge.className = 'inline-flex items-center gap-1 text-[10px] text-[#A4ABB8] bg-[#23272F] px-2 py-0.5 rounded-[6px] font-medium ml-auto border border-[#363C47]';
        this.elements.settingsTeamPermBadge.replaceChildren(
          createSvgIcon('ic-lock', 'w-3 h-3'),
          document.createTextNode('隊友唯讀')
        );
      }
    }

    if (runnerProfile) {
      const savedName = runnerProfile.name || localStorage.getItem('runner_gps_saved_nickname') || '';
      if (this.elements.settingsRunnerName) {
        this.elements.settingsRunnerName.value = savedName;
      }
      const savedAvatar = runnerProfile.avatar || localStorage.getItem('runner_gps_saved_avatar');
      if (this.elements.settingsAvatarSelector && savedAvatar) {
        this.elements.settingsAvatarSelector.querySelectorAll('.avatar-opt').forEach((b) => {
          if (b.dataset.avatar === savedAvatar) {
            b.classList.remove('border-transparent');
            b.classList.add(...AVATAR_ACTIVE_CLASSES);
          } else {
            b.classList.remove(...AVATAR_ACTIVE_CLASSES);
            b.classList.add('border-transparent');
          }
        });
      }
      const savedColor = runnerProfile.color || localStorage.getItem('runner_gps_saved_color');
      if (this.elements.settingsColorSelector && savedColor) {
        this.elements.settingsColorSelector.querySelectorAll('.color-opt').forEach((b) => {
          if (b.dataset.color && b.dataset.color.toLowerCase() === savedColor.toLowerCase()) {
            b.classList.add(...COLOR_ACTIVE_CLASSES);
          } else {
            b.classList.remove(...COLOR_ACTIVE_CLASSES);
          }
        });
      }
    }
  }

  closeCaptainSettingsModal() {
    if (this.elements.captainSettingsModal) {
      this.elements.captainSettingsModal.classList.add('hidden');
    }
  }

  toggleSettingsModal(open) {
    if (!this.elements.settingsModal) return;
    this.elements.settingsModal.classList.toggle('hidden', !open);
  }

  toggleJoinModal(open) {
    if (!this.elements.joinModal) return;
    this.elements.joinModal.classList.toggle('hidden', !open);
  }
}

export const uiController = new UIController();
