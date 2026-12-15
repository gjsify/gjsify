export { SpeechRecognition } from './recognition.js';
export type { PcmReader, SpeechRecognitionInit } from './recognition.js';

export { SpeechRecognitionEndpointEvent, SpeechRecognitionErrorEvent, SpeechRecognitionEvent } from './events.js';
export type {
    SpeechRecognitionEndpointSource,
    SpeechRecognitionErrorCode,
    SpeechRecognitionErrorEventInit,
    SpeechRecognitionEventInit,
} from './events.js';

export {
    SpeechRecognitionAlternative,
    SpeechRecognitionPhrase,
    SpeechRecognitionResult,
    SpeechRecognitionResultList,
} from './results.js';

export { available, install, isModelCached, modelCacheDir, uninstall } from './models.js';
export type {
    SpeechRecognitionAvailability,
    SpeechRecognitionInstallOptions,
    SpeechRecognitionOptions,
} from './models.js';

export { DEFAULT_RECOGNITION_MODEL, findRecognitionModel, modelFor, RECOGNITION_MODELS } from './model-manifest.js';
export type { RecognitionModelEntry, RecognitionQuality } from './model-manifest.js';

export { createSherpaEngine, describeRecognitionBackend, hasRecognitionBackend } from './backend.js';
export type {
    EndpointRules,
    RecognizerDetail,
    RecognizerEngine,
    RecognizerFrame,
    SherpaEngineConfig,
} from './backend.js';

export { createStreamingPipeline, installStreamingPipeline, openStreamingPipeline } from './pipeline.js';
export type { EndpointSource, PipelineFrame, StreamingPipeline, StreamingPipelineOptions } from './pipeline.js';

export { createFakeRecognizerEngine } from './fake-engine.js';
export type { FakeEngineStep, FakeRecognizerEngine } from './fake-engine.js';

export { DEFAULT_TRANSCRIBE_MODEL } from './model-manifest.js';
export type { RecognitionModelKind } from './model-manifest.js';

export { createSherpaOfflineEngine } from './offline-engine.js';
export type {
    OfflineDecodeOptions,
    OfflineEngine,
    OfflineResult,
    SherpaOfflineEngineConfig,
} from './offline-engine.js';

export { createFakeOfflineEngine } from './fake-offline-engine.js';
export type { FakeOfflineEngine } from './fake-offline-engine.js';

export { TRANSCRIBE_SAMPLE_RATE, transcribe } from './transcribe.js';
export type { TranscribeFile, TranscribeOptions, TranscribeSource, Transcription } from './transcribe.js';

export {
    discoverProviders,
    findProvider,
    isProviderName,
    matchModel,
    objectPathFor,
    parseResultLine,
    PROVIDER_INTERFACE,
} from './provider.js';
export type { ProviderInfo, ProviderMatch, ProviderMessage, ProviderModel } from './provider.js';
export { exportFakeProvider } from './fake-provider.js';
export type { FakeProvider, FakeProviderCall, FakeProviderConfig } from './fake-provider.js';
