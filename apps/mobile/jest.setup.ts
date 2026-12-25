// Jest (jest-expo): giả lập mô-đun native không có trong môi trường Node
jest.mock('expo-secure-store', () => {
  const m = new Map<string, string>();
  return {
    getItemAsync: jest.fn((k: string) => Promise.resolve(m.get(k) ?? null)),
    setItemAsync: jest.fn((k: string, v: string) => Promise.resolve(void m.set(k, v))),
    deleteItemAsync: jest.fn((k: string) => Promise.resolve(void m.delete(k))),
  };
});
jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);
jest.mock('expo-audio', () => ({
  useAudioPlayer: () => ({ play: jest.fn() }),
  useAudioRecorder: () => ({}),
  useAudioRecorderState: () => ({ durationMillis: 0 }),
  RecordingPresets: { HIGH_QUALITY: {} },
  AudioModule: {},
}));
