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

      const server = await device.gatt.connect();
      const service = await server.getPrimaryService(P.SERVICE_UUID);

      try {
        this.writeChar = await service.getCharacteristic(P.WRITE_UUID);
      } catch (e) {
        log('FFB1 不可用，跳过 D0 用户资料下发（阻抗可能无法测量）');
        this.writeChar = null;
      }

      this.notifyChar = await service.getCharacteristic(P.NOTIFY_UUID);
      await this.notifyChar.startNotifications();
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
