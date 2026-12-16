/**
 * AFU 体脂秤 Web Bluetooth 连接（服务 FFB0 / 通知 FFB2 / 写入 FFB1）。
 * Chrome / Edge（Android、Windows、macOS）与 Bluefy、BLE Link 等
 * 实现 Web Bluetooth 的移动浏览器可用；Safari（iOS/macOS）不支持。
 */
(function (global) {
  'use strict';

  const P = global.AFUProtocol;

  class ScaleLink {
    constructor() {
      this.device = null;
      this.notifyChar = null;
      this.writeChar = null;
      this.onNotify = null; // (packet, rawBytes) => void
      this.onState = null; // (state: 'idle'|'connecting'|'connected'|'disconnected') => void
      this.onLog = null; // (message) => void
      this.onTx = null; // (bytes: Uint8Array) => void —— 写入 FFB1 的原始帧回调（供 dump）
    }

    static get supported() {
      return typeof navigator !== 'undefined' && !!navigator.bluetooth;
    }

    async connect() {
      if (!ScaleLink.supported) {
        throw new Error('WEB_BLUETOOTH_UNSUPPORTED');
      }
      const log = (m) => this.onLog && this.onLog(m);
      this.onState && this.onState('connecting');
      // 秤亮屏广播时才能被选择；名称前缀与服务 UUID 双过滤，避免选到无关设备。
      const device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [P.SERVICE_UUID] }, { namePrefix: 'AFU' }],
        optionalServices: [P.SERVICE_UUID],
      });
      this.device = device;
      device.addEventListener('gattserverdisconnected', () => {
        this.notifyChar = null;
        this.writeChar = null;
        this.onState && this.onState('disconnected');
      });
      log(`设备已选择：${device.name || '(未命名)'}。正在建立 GATT 连接（期间请保持秤亮屏）…`);

      const server = await this.gattConnectWithRetry(device, 3);
      log('GATT 已连接，正在发现服务 FFB0…');
      const service = await server.getPrimaryService(P.SERVICE_UUID);

      try {
        this.writeChar = await service.getCharacteristic(P.WRITE_UUID);
        log('FFB1（写入）已就绪');
      } catch (e) {
        log('FFB1 不可用，跳过 D0 用户资料下发（阻抗可能无法测量）');
        this.writeChar = null;
      }

      this.notifyChar = await service.getCharacteristic(P.NOTIFY_UUID);
      log('FFB2（通知）已找到，正在订阅…');
      await this.notifyChar.startNotifications();
      log('FFB2 通知已订阅');
      this.notifyChar.addEventListener('characteristicvaluechanged', (event) => {
        const dv = event.target.value;
        const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
        const packet = P.parsePacket(bytes);
        this.onNotify && this.onNotify(packet, bytes);
      });

      this.onState && this.onState('connected');
      log(`已连接 ${device.name || '(未命名设备)'}`);
      return device;
    }

    /**
     * GATT 连接 + 重试。Linux/BlueZ（含 Flatpak 浏览器）上 connect() 常见三类问题：
     *  - 瞬态失败（OS 配对刚完成、设备在休眠边沿）→ 退避重试；
     *  - 秤已熄屏不再广播 → 重试间隔内提示用户重新踩亮；
     *  - promise 永不 resolve（Flatpak/portal 环境已知问题）→ 20 秒超时兜底。
     */
    async gattConnectWithRetry(device, attempts) {
      const log = (m) => this.onLog && this.onLog(m);
      const TIMEOUT_MS = 20000;
      for (let i = 1; i <= attempts; i++) {
        try {
          log(`GATT 连接尝试 ${i}/${attempts}…`);
          return await new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(new Error('GATT_CONNECT_TIMEOUT')),
              TIMEOUT_MS
            );
            device.gatt.connect().then(
              (server) => { clearTimeout(timer); resolve(server); },
              (err) => { clearTimeout(timer); reject(err); }
            );
          });
        } catch (e) {
          const msg = (e && e.message) || String(e);
          if (msg === 'GATT_CONNECT_TIMEOUT') {
            log(`GATT 连接超时（>${TIMEOUT_MS / 1000}s，可能被沙箱浏览器蓝牙栈挂起）`);
          } else {
            log(`GATT 连接失败：${msg}`);
          }
          if (i < attempts) {
            try { device.gatt.disconnect(); } catch (err) { /* 忽略 */ }
            log(`将在 ${1.5 * i}s 后重试；期间请重新踩亮体脂秤（保持亮屏）`);
            await new Promise((r) => setTimeout(r, 1500 * i));
          } else {
            throw new Error(msg === 'GATT_CONNECT_TIMEOUT'
              ? 'GATT 连接超时：请重试并保持秤亮屏'
              : `GATT 连接失败（${msg}），请保持秤亮屏后重试`);
          }
        }
      }
      throw new Error('GATT 连接失败');
    }

    /** 连接后下发 D0 用户资料命令，秤才会开始阻抗测量。 */
    async sendProfile(profile) {
      if (!this.writeChar) return false;
      const cmd = P.profileCommand(profile);
      try {
        await this.writeChar.writeValue(cmd);
        if (this.onTx) this.onTx(cmd);
        this.onLog && this.onLog(`D0 用户资料命令已写入 FFB1：${P.toHex(cmd)}`);
        return true;
      } catch (e) {
        this.onLog && this.onLog(`D0 写入失败：${e && e.message}`);
        return false;
      }
    }

    async disconnect() {
      if (this.device && this.device.gatt && this.device.gatt.connected) {
        try {
          await this.notifyChar && this.notifyChar.stopNotifications();
        } catch (e) { /* 忽略 */ }
        this.device.gatt.disconnect();
      }
    }
  }

  global.AFUScaleLink = ScaleLink;
})(window);
