// Giao diện công khai của module speech (ADR-0008, ADR-0025)
export { SpeechModule, createSpeechProvider } from './speech.module.js';
export {
  SPEECH_PROVIDER,
  SpeechProviderError,
  defaultVoiceFor,
  normalizeScript,
  countWords,
  type SpeechProvider,
  type SpeechProviderName,
  type SynthesisResult,
  type AudioInput,
  type PronunciationAssessment,
  type PronunciationWord,
  type PronunciationPhoneme,
  type TranscriptionResult,
  type TranscriptSegment,
} from './speech-provider.js';
export { MockSpeechProvider, MOCK_MS_PER_WORD, MOCK_TRANSCRIPTS, MOCK_TRANSCRIPTS_BY_LOCALE, wavDurationMs } from './providers/mock-speech.provider.js';
export { AzureSpeechProvider, buildSsml, parseAssessmentResponse, parseTranscriptionResponse, pronunciationAssessmentHeader, retryDelayMs, type FetchLike } from './providers/azure-speech.provider.js';
// C5/C6
export { SpeechAnalysisService, ANALYSIS_CHUNK_SEC, referenceCoverage, type SpeechAnalysis } from './analysis.service.js';
export { pronunciationBandFromPa, type PronunciationBand } from './pronunciation.js';
// D8 – thanh điệu tiếng Trung suy từ PA
export { toneScores, toneIssues, parsePinyinPhoneme, TONE_ISSUE_THRESHOLD, type ToneIssue } from './tones.js';
export { TtsService, ttsTextHash, type TtsResult } from './tts.service.js';
export { MediaAssetsService, type CreateUploadInput, type CreateUploadResult, type MediaAssetView } from './media/media-assets.service.js';
export { MediaProcessorService, mediaJobHandlers, ffmpegConfigFromEnv, type ProcessOutcome } from './media/media-processor.service.js';
export { ALLOWED_AUDIO_MIME, ALLOWED_IMAGE_MIME, MEDIA_PROCESS_JOB, MEDIA_QUEUE, WAVEFORM_PEAKS, THUMBNAIL_WIDTH, readMetadata, type MediaMetadata } from './media/media.types.js';
export * as ffmpeg from './media/ffmpeg.js';
