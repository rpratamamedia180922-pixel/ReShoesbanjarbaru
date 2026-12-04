import type { PrinterConnectionType, PrinterReceiptSettings, Shoe } from '../types/models';

export type ThermalTransport = 'BLUETOOTH' | 'USB' | 'SERIAL';

export interface ThermalPrinterStatus {
  connected: boolean;
  transport: ThermalTransport | null;
  deviceName: string | null;
  lastError: string | null;
  capabilities: {
    bluetooth: boolean;
    usb: boolean;
    serial: boolean;
  };
}

interface ConnectedHandle {
  transport: ThermalTransport;
  deviceName: string;
  writeBytes: (data: Uint8Array) => Promise<void>;
  close: () => Promise<void>;
}

interface NavigatorBluetoothLike {
  requestDevice(options: {
    filters?: Array<{ services?: string[]; namePrefix?: string }>;
    acceptAllDevices?: boolean;
    optionalServices?: string[];
  }): Promise<{
    name?: string;
    gatt?: {
      connected: boolean;
      connect(): Promise<{
        getPrimaryServices(): Promise<
          Array<{
            uuid: string;
            getCharacteristics(): Promise<
              Array<{
                properties?: { write?: boolean; writeWithoutResponse?: boolean };
                writeValue?(value: BufferSource): Promise<void>;
                writeValueWithoutResponse?(value: BufferSource): Promise<void>;
                writeValueWithResponse?(value: BufferSource): Promise<void>;
              }>
            >;
          }>
        >;
      }>;
      disconnect(): void;
    };
  }>;
}

interface NavigatorUsbLike {
  requestDevice(options: { filters: Array<{ classCode?: number }> }): Promise<{
    productName?: string;
    manufacturerName?: string;
    configuration?: {
      interfaces: Array<{
        interfaceNumber: number;
        alternates: Array<{
          endpoints: Array<{ direction: 'in' | 'out'; endpointNumber: number; type?: string }>;
        }>;
      }>;
    } | null;
    open(): Promise<void>;
    selectConfiguration(configValue: number): Promise<void>;
    claimInterface(interfaceNumber: number): Promise<void>;
    transferOut(endpointNumber: number, data: BufferSource): Promise<unknown>;
    close(): Promise<void>;
  }>;
}

interface NavigatorSerialLike {
  requestPort(): Promise<{
    getInfo?: () => { usbVendorId?: number; usbProductId?: number };
    open(options: { baudRate: number }): Promise<void>;
    writable?: WritableStream<Uint8Array> | null;
    close(): Promise<void>;
  }>;
}

const THERMAL_BLE_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
];

let activeHandle: ConnectedHandle | null = null;
let lastErrorMessage: string | null = null;
const listeners = new Set<() => void>();

function notifyListeners(): void {
  listeners.forEach((fn) => fn());
}

export function getThermalCapabilities() {
  if (typeof navigator === 'undefined') {
    return { bluetooth: false, usb: false, serial: false };
  }
  const nav = navigator as unknown as {
    bluetooth?: NavigatorBluetoothLike;
    usb?: NavigatorUsbLike;
    serial?: NavigatorSerialLike;
  };
  return {
    bluetooth: Boolean(nav.bluetooth),
    usb: Boolean(nav.usb),
    serial: Boolean(nav.serial),
  };
}

export function getThermalPrinterStatus(): ThermalPrinterStatus {
  return {
    connected: Boolean(activeHandle),
    transport: activeHandle?.transport ?? null,
    deviceName: activeHandle?.deviceName ?? null,
    lastError: lastErrorMessage,
    capabilities: getThermalCapabilities(),
  };
}

export function subscribeThermalPrinterStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function sanitizeThermalAscii(input: string): string {
  const normalized = input
    .replace(/[•·]/g, '-')
    .replace(/[—–]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/…/g, '...');
  let out = '';
  for (let i = 0; i < normalized.length; i++) {
    const code = normalized.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || (code >= 32 && code <= 126)) {
      out += normalized[i];
    } else {
      out += ' ';
    }
  }
  return out;
}

function encodeAscii(str: string): Uint8Array {
  const clean = sanitizeThermalAscii(str);
  const out = new Uint8Array(clean.length);
  for (let i = 0; i < clean.length; i++) {
    out[i] = clean.charCodeAt(i) & 0xff;
  }
  return out;
}

function concatBytes(chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const res = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    res.set(chunk, offset);
    offset += chunk.length;
  }
  return res;
}

export function buildEscPosTextReceipt(text: string, copies = 1): Uint8Array {
  const chunks: Uint8Array[] = [];
  const count = Math.max(1, Math.min(5, Math.round(copies)));
  const normalized = sanitizeThermalAscii(text).replace(/\r\n/g, '\n');

  for (let c = 0; c < count; c++) {
    chunks.push(new Uint8Array([0x1b, 0x40])); // ESC @ Reset printer
    chunks.push(new Uint8Array([0x1b, 0x61, 0x00])); // Left align
    chunks.push(encodeAscii(`${normalized}\n\n\n`));
    chunks.push(new Uint8Array([0x1d, 0x56, 0x42, 0x00])); // GS V 66 0 Partial cut + feed
  }
  return concatBytes(chunks);
}

export function buildEscPosQrTag(shoe: Shoe, copies = 1): Uint8Array {
  const chunks: Uint8Array[] = [];
  const count = Math.max(1, Math.min(5, Math.round(copies)));
  const qrData = encodeAscii(shoe.qrPayload || shoe.shoeCode);
  const storeLen = qrData.length + 3;
  const pL = storeLen & 0xff;
  const pH = (storeLen >> 8) & 0xff;

  for (let c = 0; c < count; c++) {
    chunks.push(new Uint8Array([0x1b, 0x40])); // Reset
    chunks.push(new Uint8Array([0x1b, 0x61, 0x01])); // Center align
    chunks.push(new Uint8Array([0x1b, 0x45, 0x01])); // Bold ON
    chunks.push(encodeAscii(`RESHOES BANJARBARU\n${shoe.shoeCode}\n`));
    chunks.push(new Uint8Array([0x1b, 0x45, 0x00])); // Bold OFF

    // ESC/POS Native QR Code commands (Model 2, size 6, error correction M)
    chunks.push(new Uint8Array([0x1d, 0x28, 0x6b, 0x04, 0x00, 0x31, 0x41, 0x32, 0x00]));
    chunks.push(new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x43, 0x06]));
    chunks.push(new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x45, 0x31]));
    chunks.push(new Uint8Array([0x1d, 0x28, 0x6b, pL, pH, 0x31, 0x50, 0x30]));
    chunks.push(qrData);
    chunks.push(new Uint8Array([0x1d, 0x28, 0x6b, 0x03, 0x00, 0x31, 0x51, 0x30]));

    chunks.push(
      encodeAscii(
        `\nOrder: ${shoe.orderNumber}\n${shoe.customerName}\n${shoe.brand}${shoe.model ? ` ${shoe.model}` : ''}\n${shoe.serviceName}\n\n\n`
      )
    );
    chunks.push(new Uint8Array([0x1d, 0x56, 0x42, 0x00]));
  }
  return concatBytes(chunks);
}

async function connectBluetoothPrinter(): Promise<ConnectedHandle> {
  const nav = navigator as unknown as { bluetooth?: NavigatorBluetoothLike };
  if (!nav.bluetooth) {
    throw new Error('Browser/perangkat ini belum mendukung Web Bluetooth.');
  }
  const device = await nav.bluetooth.requestDevice({
    acceptAllDevices: true,
    optionalServices: THERMAL_BLE_SERVICES,
  });
  if (!device.gatt) {
    throw new Error('Perangkat Bluetooth tidak memiliki layanan GATT.');
  }
  const server = await device.gatt.connect();
  const services = await server.getPrimaryServices();
  let writableChar: {
    properties?: { write?: boolean; writeWithoutResponse?: boolean };
    writeValue?(value: BufferSource): Promise<void>;
    writeValueWithoutResponse?(value: BufferSource): Promise<void>;
    writeValueWithResponse?(value: BufferSource): Promise<void>;
  } | null = null;

  for (const svc of services) {
    const chars = await svc.getCharacteristics();
    for (const ch of chars) {
      if (ch.properties?.writeWithoutResponse || ch.properties?.write) {
        writableChar = ch;
        break;
      }
    }
    if (writableChar) break;
  }

  if (!writableChar) {
    device.gatt.disconnect();
    throw new Error('Karakteristik tulis Bluetooth printer thermal tidak ditemukan.');
  }

  return {
    transport: 'BLUETOOTH',
    deviceName: device.name || 'Bluetooth Thermal Printer',
    writeBytes: async (data: Uint8Array) => {
      const chunkSize = 20;
      for (let i = 0; i < data.length; i += chunkSize) {
        const chunk = data.slice(i, i + chunkSize);
        if (writableChar?.properties?.writeWithoutResponse && writableChar.writeValueWithoutResponse) {
          await writableChar.writeValueWithoutResponse(chunk);
        } else if (writableChar?.writeValueWithResponse) {
          await writableChar.writeValueWithResponse(chunk);
        } else if (writableChar?.writeValue) {
          await writableChar.writeValue(chunk);
        }
      }
    },
    close: async () => {
      if (device.gatt?.connected) {
        device.gatt.disconnect();
      }
    },
  };
}

async function connectUsbPrinter(): Promise<ConnectedHandle> {
  const nav = navigator as unknown as { usb?: NavigatorUsbLike };
  if (!nav.usb) {
    throw new Error('Browser ini belum mendukung WebUSB untuk printer thermal USB.');
  }
  const device = await nav.usb.requestDevice({
    filters: [{ classCode: 7 }, {}],
  });
  await device.open();
  if (!device.configuration) {
    await device.selectConfiguration(1);
  }
  let ifaceNum = 0;
  let outEndpoint = 1;
  const interfaces = device.configuration?.interfaces ?? [];
  for (const iface of interfaces) {
    for (const alt of iface.alternates) {
      const ep = alt.endpoints.find((e) => e.direction === 'out');
      if (ep) {
        ifaceNum = iface.interfaceNumber;
        outEndpoint = ep.endpointNumber;
        break;
      }
    }
  }
  await device.claimInterface(ifaceNum);

  return {
    transport: 'USB',
    deviceName: device.productName || device.manufacturerName || 'USB Thermal Printer',
    writeBytes: async (data: Uint8Array) => {
      await device.transferOut(outEndpoint, data);
    },
    close: async () => {
      await device.close();
    },
  };
}

async function connectSerialPrinter(): Promise<ConnectedHandle> {
  const nav = navigator as unknown as { serial?: NavigatorSerialLike };
  if (!nav.serial) {
    throw new Error('Browser ini belum mendukung Web Serial untuk port printer COM.');
  }
  const port = await nav.serial.requestPort();
  await port.open({ baudRate: 9600 });

  return {
    transport: 'SERIAL',
    deviceName: 'Serial Thermal Printer (9600 baud)',
    writeBytes: async (data: Uint8Array) => {
      if (!port.writable) {
        throw new Error('Port serial printer tidak siap menerima data.');
      }
      const writer = port.writable.getWriter();
      try {
        await writer.write(data);
      } finally {
        writer.releaseLock();
      }
    },
    close: async () => {
      await port.close();
    },
  };
}

export function resolvePreferredTransport(connectionType?: PrinterConnectionType): ThermalTransport {
  if (connectionType === 'USB_ESCPOS') return 'USB';
  if (connectionType === 'SERIAL_ESCPOS') return 'SERIAL';
  return 'BLUETOOTH';
}

export async function connectThermalPrinter(
  transport?: ThermalTransport
): Promise<{ ok: boolean; deviceName?: string; transport?: ThermalTransport; error?: string }> {
  const caps = getThermalCapabilities();
  const chosen: ThermalTransport =
    transport ?? (caps.bluetooth ? 'BLUETOOTH' : caps.usb ? 'USB' : caps.serial ? 'SERIAL' : 'BLUETOOTH');

  try {
    if (activeHandle) {
      await activeHandle.close().catch(() => undefined);
      activeHandle = null;
    }
    const handle =
      chosen === 'USB'
        ? await connectUsbPrinter()
        : chosen === 'SERIAL'
          ? await connectSerialPrinter()
          : await connectBluetoothPrinter();

    activeHandle = handle;
    lastErrorMessage = null;
    notifyListeners();
    return { ok: true, deviceName: handle.deviceName, transport: handle.transport };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menghubungkan printer thermal.';
    lastErrorMessage = message;
    notifyListeners();
    return { ok: false, error: message };
  }
}

export async function disconnectThermalPrinter(): Promise<void> {
  if (activeHandle) {
    await activeHandle.close().catch(() => undefined);
    activeHandle = null;
    lastErrorMessage = null;
    notifyListeners();
  }
}

export async function printEscPosPayload(
  bytes: Uint8Array,
  preferredConnectionType?: PrinterConnectionType
): Promise<{ ok: boolean; method: 'THERMAL_DIRECT' | 'CANCELLED_OR_UNSUPPORTED'; error?: string }> {
  try {
    if (!activeHandle) {
      const transport = resolvePreferredTransport(preferredConnectionType);
      const conn = await connectThermalPrinter(transport);
      if (!conn.ok) {
        return { ok: false, method: 'CANCELLED_OR_UNSUPPORTED', error: conn.error };
      }
    }
    if (!activeHandle) {
      return { ok: false, method: 'CANCELLED_OR_UNSUPPORTED', error: 'Printer thermal belum terhubung.' };
    }
    await activeHandle.writeBytes(bytes);
    lastErrorMessage = null;
    notifyListeners();
    return { ok: true, method: 'THERMAL_DIRECT' };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal mengirim data ke printer thermal.';
    lastErrorMessage = message;
    // Reset stale handle so next click re-connects cleanly
    if (activeHandle) {
      await activeHandle.close().catch(() => undefined);
      activeHandle = null;
    }
    notifyListeners();
    return { ok: false, method: 'CANCELLED_OR_UNSUPPORTED', error: message };
  }
}

export async function printDocumentWithThermalSupport(options: {
  plainText?: string;
  qrShoe?: Shoe | null;
  printerSettings?: PrinterReceiptSettings;
  forceDirectThermal?: boolean;
  onStatus?: (msg: string, tone: 'success' | 'info' | 'warning') => void;
}): Promise<void> {
  const { plainText, qrShoe, printerSettings, forceDirectThermal, onStatus } = options;
  const connType = printerSettings?.connectionType ?? 'THERMAL_BRIDGE';
  const copies = printerSettings?.copies ?? 1;
  const wantsDirectThermal =
    forceDirectThermal ||
    Boolean(activeHandle) ||
    connType === 'BLUETOOTH_ESCPOS' ||
    connType === 'USB_ESCPOS' ||
    connType === 'SERIAL_ESCPOS';

  const escPosBytes = qrShoe
    ? buildEscPosQrTag(qrShoe, copies)
    : plainText
      ? buildEscPosTextReceipt(plainText, copies)
      : null;

  if (wantsDirectThermal && escPosBytes) {
    const res = await printEscPosPayload(escPosBytes, connType);
    if (res.ok) {
      onStatus?.(`Berhasil mencetak langsung ke ${activeHandle?.deviceName ?? 'Printer Thermal'}.`, 'success');
      return;
    }
    if (forceDirectThermal) {
      onStatus?.(
        res.error ? `Printer thermal belum terhubung (${res.error}). Membuka dialog cetak sistem.` : 'Membuka dialog cetak sistem.',
        'warning'
      );
    }
  }

  window.print();
}
