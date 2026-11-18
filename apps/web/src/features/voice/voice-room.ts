import type { Room } from 'livekit-client';

/**
 * Đợt 5 (ADR-0049) – kết nối phòng thoại: LiveKit thật (`livekit-client` nạp động – không vào bundle trang khác) hoặc phòng giả lập
 * (dev/E2E, `provider = mock` – không có âm thanh). Trạng thái: connecting → live → ended; `agentSpeaking` để hiển thị "AI đang nói".
 * Âm thanh của agent phát qua phần tử <audio> ẩn; micro chỉ bật trong phiên và tắt khi rời phòng. Không ghi âm phía web.
 */
export type VoiceRoomState = 'idle' | 'connecting' | 'live' | 'ended' | 'error';

export interface VoiceRoomEvents {
  onState(state: VoiceRoomState): void;
  onAgentSpeaking(speaking: boolean): void;
  onAgentJoined(): void;
}

export interface VoiceRoomClient {
  connect(url: string, token: string): Promise<void>;
  setMicEnabled(enabled: boolean): Promise<void>;
  disconnect(): Promise<void>;
}

export class MockVoiceRoom implements VoiceRoomClient {
  private timers: ReturnType<typeof setInterval>[] = [];
  constructor(private readonly ev: VoiceRoomEvents) {}

  async connect(): Promise<void> {
    this.ev.onState('connecting');
    await new Promise((r) => setTimeout(r, 200));
    this.ev.onState('live');
    this.ev.onAgentJoined();
    let speaking = true;
    this.ev.onAgentSpeaking(true);
    this.timers.push(
      setInterval(() => {
        speaking = !speaking;
        this.ev.onAgentSpeaking(speaking);
      }, 2500),
    );
  }

  async setMicEnabled(): Promise<void> {}

  async disconnect(): Promise<void> {
    for (const t of this.timers) clearInterval(t);
    this.timers = [];
    this.ev.onAgentSpeaking(false);
    this.ev.onState('ended');
  }
}

export class LivekitVoiceRoom implements VoiceRoomClient {
  private room: Room | null = null;
  private audioEls: HTMLMediaElement[] = [];
  constructor(private readonly ev: VoiceRoomEvents) {}

  async connect(url: string, token: string): Promise<void> {
    this.ev.onState('connecting');
    const { Room, RoomEvent, Track } = await import('livekit-client');
    const room = new Room({ adaptiveStream: true, dynacast: true });
    this.room = room;
    room.on(RoomEvent.TrackSubscribed, (track) => {
      if (track.kind !== Track.Kind.Audio) return;
      const el = track.attach();
      el.setAttribute('data-voice-agent-audio', '1');
      el.style.display = 'none';
      document.body.appendChild(el);
      this.audioEls.push(el);
    });
    room.on(RoomEvent.ParticipantConnected, () => this.ev.onAgentJoined());
    room.on(RoomEvent.ActiveSpeakersChanged, (speakers) => this.ev.onAgentSpeaking(speakers.some((p) => p.identity !== room.localParticipant.identity)));
    room.on(RoomEvent.Disconnected, () => {
      this.cleanup();
      this.ev.onState('ended');
    });
    try {
      await room.connect(url, token);
      if (room.remoteParticipants.size > 0) this.ev.onAgentJoined();
      await room.localParticipant.setMicrophoneEnabled(true);
      this.ev.onState('live');
    } catch (err) {
      this.cleanup();
      this.ev.onState('error');
      throw err;
    }
  }

  async setMicEnabled(enabled: boolean): Promise<void> {
    await this.room?.localParticipant.setMicrophoneEnabled(enabled);
  }

  private cleanup(): void {
    for (const el of this.audioEls) el.remove();
    this.audioEls = [];
  }

  async disconnect(): Promise<void> {
    await this.room?.localParticipant.setMicrophoneEnabled(false).catch(() => undefined);
    await this.room?.disconnect();
    this.cleanup();
    this.room = null;
  }
}

export function createVoiceRoom(provider: 'livekit' | 'mock', ev: VoiceRoomEvents): VoiceRoomClient {
  return provider === 'livekit' ? new LivekitVoiceRoom(ev) : new MockVoiceRoom(ev);
}
