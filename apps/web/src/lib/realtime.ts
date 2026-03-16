import { decodeOutboundEvent, encodeEnvelope, type InboundEventType, type OutboundEvent } from '@territorish/protocol';

type RealtimeListener = (event: OutboundEvent) => void;

export class RealtimeClient {
  private socket: WebSocket | null = null;

  constructor(private readonly ticket: string, private readonly listener: RealtimeListener) {}

  connect(): void {
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    this.socket = new WebSocket(`${protocol}://${window.location.host}/realtime?ticket=${this.ticket}`);
    this.socket.binaryType = 'arraybuffer';
    this.socket.onmessage = (event) => {
      const payload = new Uint8Array(event.data as ArrayBuffer);
      this.listener(decodeOutboundEvent(payload));
    };
  }

  send<TPayload>(type: InboundEventType, payload: TPayload): void {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return;
    }

    this.socket.send(encodeEnvelope(type, payload));
  }

  close(): void {
    this.socket?.close();
    this.socket = null;
  }
}
