/**
 * @file map-renderer.js
 * @description UI 與地圖渲染層：Google Maps 向量渲染器
 * 採用瑞士戶外儀表板霧面石墨地形配色 (Matte Graphite Topographic Style)，
 * 支援銳利無光暈向量指針 Marker、自訂軌跡 Polyline、安全 InfoWindow 及視角邊界縮放。
 */

import { createSafeElement } from '../security.js';
import { createSvgIcon } from './svg-icon.js';
import { formatPace } from '../services/geolocation-service.js';
import { batteryService } from '../services/battery-service.js';

// Google 地圖霧面石墨地形配色方案（突顯 #FF5E1A 與高對比跑友軌跡）
const DARK_MAP_STYLES = [
  { elementType: 'geometry', stylers: [{ color: '#141619' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#0B0C0E' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#8A92A0' }] },
  {
    featureType: 'administrative.locality',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#CBD5E1' }]
  },
  {
    featureType: 'poi',
    elementType: 'labels',
    stylers: [{ visibility: 'off' }]
  },
  {
    featureType: 'poi.park',
    elementType: 'geometry',
    stylers: [{ color: '#171F1B' }]
  },
  {
    featureType: 'landscape.natural',
    elementType: 'geometry',
    stylers: [{ color: '#161A1D' }]
  },
  {
    featureType: 'road',
    elementType: 'geometry',
    stylers: [{ color: '#242830' }]
  },
  {
    featureType: 'road',
    elementType: 'geometry.stroke',
    stylers: [{ color: '#181B20' }]
  },
  {
    featureType: 'road',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#707887' }]
  },
  {
    featureType: 'road.highway',
    elementType: 'geometry',
    stylers: [{ color: '#323844' }]
  },
  {
    featureType: 'transit',
    elementType: 'geometry',
    stylers: [{ color: '#1C2026' }]
  },
  {
    featureType: 'water',
    elementType: 'geometry',
    stylers: [{ color: '#0C0E12' }]
  },
  {
    featureType: 'water',
    elementType: 'labels.text.fill',
    stylers: [{ color: '#64748B' }]
  }
];

class MapRenderer {
  constructor() {
    this.map = null;
    this.isMapReady = false;
    this.runners = new Map();
    this.selfRunnerId = null;
    this.activeInfoWindow = null;
    this.onQuickShoutCallback = null;
    this.currentMapType = 'roadmap';
  }

  setOnQuickShout(callback) {
    this.onQuickShoutCallback = callback;
  }

  /**
   * 動態載入 Google Maps API
   */
  async loadGoogleMaps(apiKey) {
    if (window.google && window.google.maps) {
      this.isMapReady = true;
      return;
    }

    if (!apiKey) {
      throw new Error('未設定 Google Maps API Key');
    }

    window.gm_authFailure = () => {
      console.warn('[MapRenderer] Google Maps API 認證警告：請確認 Google Cloud 專案是否啟用 Maps JavaScript API。');
    };

    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(apiKey)}&libraries=geometry`;
      script.async = true;
      script.defer = true;
      script.onload = () => {
        this.isMapReady = true;
        console.log('[MapRenderer] Google Maps API 載入成功');
        resolve();
      };
      script.onerror = () => {
        reject(new Error('Google Maps 載入失敗，請確認網路連線。'));
      };
      document.head.appendChild(script);
    });
  }

  /**
   * 初始化深炭灰地形地圖實例
   */
  initMap(containerId, defaultCenter = { lat: 25.033964, lng: 121.564468, zoom: 16 }) {
    if (!this.isMapReady || !window.google || !window.google.maps) {
      throw new Error('Google Maps API 尚未就緒');
    }

    const container = document.getElementById(containerId);
    if (!container) return;

    this.map = new google.maps.Map(container, {
      center: { lat: defaultCenter.lat, lng: defaultCenter.lng },
      zoom: defaultCenter.zoom,
      mapTypeId: this.currentMapType === 'satellite' ? google.maps.MapTypeId.HYBRID : google.maps.MapTypeId.ROADMAP,
      styles: DARK_MAP_STYLES,
      fullscreenControl: false,
      streetViewControl: false,
      mapTypeControl: false,
      zoomControl: true,
      zoomControlOptions: {
        position: google.maps.ControlPosition.RIGHT_CENTER
      }
    });

    console.log('[MapRenderer] 霧面石墨地形 Google 地圖初始化完成');
  }

  /**
   * 切換回地圖視圖後觸發安全重繪，避免容器顯示後圖磚錯位
   */
  triggerResize() {
    if (this.map && window.google && window.google.maps) {
      google.maps.event.trigger(this.map, 'resize');
    }
  }

  setSelfRunnerId(id) {
    this.selfRunnerId = id;
  }

  /**
   * 生成銳利無光暈的專業戶外跑友 Marker SVG
   */
  generateMarkerIcon(color, avatar, isOnline = true, isSelf = false) {
    const opacity = isOnline ? '1.0' : '0.5';
    const mainColor = color || '#FF5E1A';
    const ringColor = isSelf ? '#FF5E1A' : '#363C47';
    const safeAvatar = String(avatar || '●').replace(/[<>&"']/g, '');

    const svg = `
      <svg xmlns="http://www.w3.org/2000/svg" width="46" height="56" viewBox="0 0 46 56" opacity="${opacity}">
        <path d="M 23 2 C 11.5 2 2.5 11 2.5 22.5 C 2.5 34.5 23 54 23 54 C 23 54 43.5 34.5 43.5 22.5 C 43.5 11 34.5 2 23 2 Z"
              fill="#141619" stroke="${mainColor}" stroke-width="${isSelf ? '3' : '2.5'}" />
        <circle cx="23" cy="22.5" r="14" fill="#1C1F24" stroke="${ringColor}" stroke-width="1.25" />
        <text x="23" y="28.5" font-size="15" text-anchor="middle" font-family="Apple Color Emoji, Segoe UI Emoji, sans-serif">${safeAvatar}</text>
      </svg>
    `;

    return {
      url: 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg),
      scaledSize: new google.maps.Size(46, 56),
      anchor: new google.maps.Point(23, 54)
    };
  }

  /**
   * 安全建立 InfoWindow 內容 (含等寬數據、SVG 電量徽章與去彩虹化一鍵喊話)
   */
  createSafeInfoWindowContent(runner, isSelf = false) {
    const isOnline = runner.isOnline !== false;
    const speedStr = runner.speed ? `${(runner.speed * 3.6).toFixed(1)} km/h` : '靜止中';
    const paceStr = formatPace(runner.speed);
    const distStr = `${((runner.totalDistanceMeters || 0) / 1000).toFixed(1)} km`;
    const bat = batteryService.formatBattery(runner.battery);

    let shoutActions = null;
    if (!isSelf && this.onQuickShoutCallback) {
      const quickOptions = [
        { label: '加油衝刺', shout: '大家加油！最後衝刺！', type: 'cheer', icon: 'ic-bolt', warn: false },
        { label: '等我一下', shout: '等我一下！放慢配速', type: 'wait', icon: 'ic-hand-stop', warn: false },
        { label: '補給站見', shout: '我在補給站等大家', type: 'supply', icon: 'ic-droplet', warn: false },
        { label: '注意路況', shout: '注意前方路況，小心紅燈！', type: 'warning', icon: 'ic-alert-triangle', warn: true }
      ];

      shoutActions = createSafeElement('div', { class: 'pt-2 border-t border-[#262A32] space-y-1.5' }, [
        createSafeElement('div', { class: 'text-[10px] text-[#A4ABB8] font-semibold uppercase tracking-wider flex items-center gap-1' }, [
          createSvgIcon('ic-megaphone', 'w-3 h-3 text-[#FF7A40]'),
          createSafeElement('span', {}, '一鍵對他喊話')
        ]),
        createSafeElement(
          'div',
          { class: 'grid grid-cols-2 gap-1.5 text-[11px]' },
          quickOptions.map((opt) =>
            createSafeElement(
              'button',
              {
                type: 'button',
                class: opt.warn
                  ? 'p-1.5 rounded-[8px] bg-[#F59E0B]/12 hover:bg-[#F59E0B]/20 text-[#FBBF24] border border-[#F59E0B]/45 font-semibold transition flex items-center justify-center gap-1'
                  : 'p-1.5 rounded-[8px] bg-[#1C1F24] hover:bg-[#252930] text-[#F5F6F8] border border-[#303642] font-semibold transition flex items-center justify-center gap-1',
                'data-shout': opt.shout,
                'data-type': opt.type
              },
              [
                createSvgIcon(opt.icon, opt.warn ? 'w-3 h-3 text-[#F59E0B]' : 'w-3 h-3 text-[#A4ABB8]'),
                createSafeElement('span', {}, opt.label)
              ]
            )
          )
        )
      ]);

      shoutActions.querySelectorAll('button[data-shout]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const text = btn.dataset.shout;
          const type = btn.dataset.type;
          this.onQuickShoutCallback(text, type, runner.id || null);
          if (this.activeInfoWindow) this.activeInfoWindow.close();
        });
      });
    }

    return createSafeElement('div', { class: 'p-3 min-w-[205px] bg-[#141619] text-[#F5F6F8] rounded-[12px] font-sans text-xs space-y-2' }, [
      createSafeElement('div', { class: 'flex items-center gap-1.5 border-b border-[#262A32] pb-2' }, [
        createSafeElement('span', { class: 'text-base leading-none' }, runner.avatar || '🏃‍♂️'),
        createSafeElement('span', { class: 'font-bold text-sm text-[#F5F6F8] truncate max-w-[92px]' }, runner.name || '跑友'),
        createSafeElement(
          'span',
          {
            class: `text-[10px] px-1.5 py-0.5 rounded-[4px] telemetry-num ${bat.badgeBg} ${bat.colorClass} border ${bat.badgeBorder} inline-flex items-center gap-1 ml-auto`
          },
          [
            createSvgIcon(bat.symbolId, 'w-3 h-3'),
            createSafeElement('span', {}, bat.text)
          ]
        ),
        createSafeElement('span', {
          class: `w-2 h-2 rounded-full flex-shrink-0 ${isOnline ? 'bg-[#22C55E]' : 'bg-[#707887]'}`
        })
      ]),
      createSafeElement('div', { class: 'flex justify-between items-center text-[#A4ABB8]' }, [
        createSafeElement('span', { class: 'telemetry-label' }, '即時配速'),
        createSafeElement('span', { class: 'telemetry-num font-bold text-[#FF7A40]' }, paceStr)
      ]),
      createSafeElement('div', { class: 'flex justify-between items-center text-[#A4ABB8]' }, [
        createSafeElement('span', { class: 'telemetry-label' }, '當前速度'),
        createSafeElement('span', { class: 'telemetry-num text-[#F5F6F8] font-semibold' }, speedStr)
      ]),
      createSafeElement('div', { class: 'flex justify-between items-center text-[#A4ABB8]' }, [
        createSafeElement('span', { class: 'telemetry-label' }, '累積里程'),
        createSafeElement('span', { class: 'telemetry-num text-[#F5F6F8] font-semibold' }, distStr)
      ]),
      shoutActions
    ].filter(Boolean));
  }

  /**
   * 更新或繪製跑友標記與軌跡
   */
  updateRunner(runnerId, runnerData, isSelf = false) {
    if (!this.map || !window.google || !window.google.maps || !runnerData) return;
    const lat = Number(runnerData.lat);
    const lng = Number(runnerData.lng);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

    const pos = new google.maps.LatLng(lat, lng);
    const color = runnerData.color || '#FF5E1A';
    const avatar = runnerData.avatar || '🏃‍♂️';
    const isOnline = runnerData.isOnline !== false;

    let runnerObj = this.runners.get(runnerId);

    if (!runnerObj) {
      const marker = new google.maps.Marker({
        position: pos,
        map: this.map,
        title: runnerData.name || '跑友',
        icon: this.generateMarkerIcon(color, avatar, isOnline, isSelf),
        zIndex: isSelf ? 999 : 100
      });

      const polyline = new google.maps.Polyline({
        path: [pos],
        geodesic: true,
        strokeColor: color,
        strokeOpacity: 0.9,
        strokeWeight: 4,
        map: this.map
      });

      const infoWindow = new google.maps.InfoWindow({
        content: this.createSafeInfoWindowContent(runnerData, isSelf)
      });

      let accuracyCircle = null;
      if (isSelf && Number.isFinite(Number(runnerData.accuracy))) {
        accuracyCircle = new google.maps.Circle({
          strokeColor: color,
          strokeOpacity: 0.45,
          strokeWeight: 1,
          fillColor: color,
          fillOpacity: 0.1,
          map: this.map,
          center: pos,
          radius: Number(runnerData.accuracy)
        });
      }

      runnerObj = {
        marker,
        polyline,
        infoWindow,
        accuracyCircle,
        lastPos: pos,
        latestData: { ...runnerData },
        isSelf: !!isSelf,
        shoutOverlay: null,
        shoutTimer: null
      };

      // 總是從 runnerObj.latestData 重建 InfoWindow，修復閉包讀取過期配速/電量問題
      marker.addListener('click', () => {
        if (this.activeInfoWindow) this.activeInfoWindow.close();
        infoWindow.setContent(this.createSafeInfoWindowContent(runnerObj.latestData, runnerObj.isSelf));
        infoWindow.open(this.map, marker);
        this.activeInfoWindow = infoWindow;
      });

      this.runners.set(runnerId, runnerObj);
    } else {
      runnerObj.latestData = { ...runnerData };
      runnerObj.isSelf = !!isSelf;
      runnerObj.marker.setTitle(runnerData.name || '跑友');
      runnerObj.marker.setPosition(pos);
      runnerObj.marker.setIcon(this.generateMarkerIcon(color, avatar, isOnline, isSelf));

      const path = runnerObj.polyline.getPath();
      path.push(pos);
      if (path.getLength() > 300) {
        path.removeAt(0);
      }

      if (runnerObj.accuracyCircle) {
        runnerObj.accuracyCircle.setCenter(pos);
        if (Number.isFinite(Number(runnerData.accuracy))) {
          runnerObj.accuracyCircle.setRadius(Number(runnerData.accuracy));
        }
      }

      if (runnerObj.shoutOverlay) {
        runnerObj.shoutOverlay.setPosition(pos);
      }

      runnerObj.lastPos = pos;
    }
  }

  /**
   * 在跑友地圖標記上方顯示動態氣泡 (Speech Bubble)
   */
  showShoutBubble(runnerId, text, avatar = '🏃‍♂️') {
    if (!this.map || !window.google || !window.google.maps) return;
    const runnerObj = this.runners.get(runnerId);
    if (!runnerObj || !runnerObj.lastPos) return;

    if (runnerObj.shoutTimer) {
      clearTimeout(runnerObj.shoutTimer);
      runnerObj.shoutTimer = null;
    }
    if (runnerObj.shoutOverlay) {
      runnerObj.shoutOverlay.setMap(null);
      runnerObj.shoutOverlay = null;
    }

    if (!this.ShoutOverlayClass) {
      this.ShoutOverlayClass = class extends google.maps.OverlayView {
        constructor(position, contentNode, mapInstance) {
          super();
          this.position = position;
          this.contentNode = contentNode;
          this.div = null;
          this.setMap(mapInstance);
        }

        onAdd() {
          this.div = document.createElement('div');
          this.div.className = 'runner-shout-overlay';
          this.div.appendChild(this.contentNode);
          const panes = this.getPanes();
          if (panes && panes.overlayMouseTarget) {
            panes.overlayMouseTarget.appendChild(this.div);
          }
        }

        draw() {
          const overlayProjection = this.getProjection();
          if (!overlayProjection || !this.div || !this.position) return;
          const point = overlayProjection.fromLatLngToDivPixel(this.position);
          if (point) {
            this.div.style.left = point.x + 'px';
            this.div.style.top = (point.y - 58) + 'px';
          }
        }

        setPosition(pos) {
          this.position = pos;
          this.draw();
        }

        onRemove() {
          if (this.div && this.div.parentNode) {
            this.div.parentNode.removeChild(this.div);
            this.div = null;
          }
        }
      };
    }

    const bubbleEl = createSafeElement('div', { class: 'runner-shout-bubble' }, [
      createSvgIcon('ic-megaphone', 'w-3.5 h-3.5 text-[#FF5E1A]'),
      createSafeElement('span', { class: 'truncate max-w-[165px]' }, text)
    ]);

    const overlay = new this.ShoutOverlayClass(runnerObj.lastPos, bubbleEl, this.map);
    runnerObj.shoutOverlay = overlay;

    runnerObj.shoutTimer = setTimeout(() => {
      if (runnerObj.shoutOverlay) {
        runnerObj.shoutOverlay.setMap(null);
        runnerObj.shoutOverlay = null;
      }
      runnerObj.shoutTimer = null;
    }, 6000);
  }

  removeRunner(runnerId) {
    const runnerObj = this.runners.get(runnerId);
    if (runnerObj) {
      if (runnerObj.shoutTimer) clearTimeout(runnerObj.shoutTimer);
      if (runnerObj.shoutOverlay) runnerObj.shoutOverlay.setMap(null);
      if (runnerObj.marker) runnerObj.marker.setMap(null);
      if (runnerObj.polyline) runnerObj.polyline.setMap(null);
      if (runnerObj.accuracyCircle) runnerObj.accuracyCircle.setMap(null);
      if (runnerObj.infoWindow) runnerObj.infoWindow.close();
      this.runners.delete(runnerId);
    }
  }

  clearAllRunners(keepSelf = false) {
    this.runners.forEach((runnerObj, id) => {
      if (keepSelf && id === this.selfRunnerId) return;
      if (runnerObj.shoutTimer) clearTimeout(runnerObj.shoutTimer);
      if (runnerObj.shoutOverlay) runnerObj.shoutOverlay.setMap(null);
      if (runnerObj.marker) runnerObj.marker.setMap(null);
      if (runnerObj.polyline) runnerObj.polyline.setMap(null);
      if (runnerObj.accuracyCircle) runnerObj.accuracyCircle.setMap(null);
      if (runnerObj.infoWindow) runnerObj.infoWindow.close();
      this.runners.delete(id);
    });
  }

  panTo(lat, lng, zoom = null) {
    if (!this.map || !window.google || !window.google.maps) return false;
    const safeLat = Number(lat);
    const safeLng = Number(lng);
    if (!Number.isFinite(safeLat) || !Number.isFinite(safeLng)) return false;
    this.map.panTo(new google.maps.LatLng(safeLat, safeLng));
    if (zoom) this.map.setZoom(zoom);
    return true;
  }

  focusRunner(runnerId) {
    if (!this.map || !window.google || !window.google.maps) return false;
    const runnerObj = this.runners.get(runnerId);
    if (!runnerObj || !runnerObj.marker) return false;

    const pos = runnerObj.marker.getPosition();
    if (!pos) return false;

    this.map.panTo(pos);
    this.map.setZoom(17);

    if (runnerObj.infoWindow) {
      if (this.activeInfoWindow) this.activeInfoWindow.close();
      if (runnerObj.latestData) {
        runnerObj.infoWindow.setContent(this.createSafeInfoWindowContent(runnerObj.latestData, runnerObj.isSelf));
      }
      runnerObj.infoWindow.open(this.map, runnerObj.marker);
      this.activeInfoWindow = runnerObj.infoWindow;
    }

    if (runnerObj.marker.setAnimation) {
      runnerObj.marker.setAnimation(google.maps.Animation.BOUNCE);
      setTimeout(() => {
        runnerObj.marker.setAnimation(null);
      }, 1400);
    }

    return true;
  }

  fitAllRunners() {
    if (!this.map || !window.google || !window.google.maps || this.runners.size === 0) {
      return { count: 0, applied: false };
    }
    const bounds = new google.maps.LatLngBounds();
    let count = 0;
    this.runners.forEach((r) => {
      if (r.marker && r.marker.getPosition()) {
        bounds.extend(r.marker.getPosition());
        count++;
      }
    });

    if (count === 1) {
      this.map.panTo(bounds.getCenter());
      this.map.setZoom(16);
      return { count: 1, applied: true };
    } else if (count > 1) {
      this.map.fitBounds(bounds, 50);
      return { count, applied: true };
    }
    return { count: 0, applied: false };
  }

  setMapType(type) {
    const normalized = (type === 'satellite' || type === 'hybrid') ? 'satellite' : 'roadmap';
    this.currentMapType = normalized;
    if (!this.map || !window.google || !window.google.maps) return normalized;
    if (normalized === 'satellite') {
      this.map.setMapTypeId(google.maps.MapTypeId.HYBRID);
    } else {
      this.map.setMapTypeId(google.maps.MapTypeId.ROADMAP);
      this.map.setOptions({ styles: DARK_MAP_STYLES });
    }
    return normalized;
  }
}

export const mapRenderer = new MapRenderer();
