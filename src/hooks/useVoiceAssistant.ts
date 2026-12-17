import { useCallback, useEffect, useRef, useState } from 'react';

export type VoiceLanguage = 'en-IN' | 'hi-IN' | 'hinglish';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

export function useVoiceAssistant(options: {
  language: VoiceLanguage;
  voiceEnabled: boolean;
  onTranscript: (text: string) => void;
}) {
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [interimText, setInterimText] = useState('');
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<{ id: string; text: string; lang: VoiceLanguage; ts: string }>>([]);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUri] = useState<string>('');

  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);

  const SpeechRecConstructor =
    typeof window !== 'undefined'
      ? ((window as unknown as Record<string, unknown>).SpeechRecognition ||
          (window as unknown as Record<string, unknown>).webkitSpeechRecognition) as
          | (new () => SpeechRecognitionInstance)
          | undefined
      : undefined;

  const speechSupported = Boolean(SpeechRecConstructor);
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  useEffect(() => {
    if (!ttsSupported) return;
    const loadVoices = () => {
      const voices = window.speechSynthesis.getVoices();
      setAvailableVoices(voices);
      if (!selectedVoiceUri && voices.length > 0) {
        const preferred =
          voices.find((v) => v.lang.startsWith('en')) || voices[0];
        if (preferred) setSelectedVoiceUri(preferred.voiceURI);
      }
    };
    loadVoices();
    window.speechSynthesis.onvoiceschanged = loadVoices;
    return () => {
      window.speechSynthesis.onvoiceschanged = null;
    };
  }, [ttsSupported, selectedVoiceUri]);

  const stopSpeaking = useCallback(() => {
    if (ttsSupported) {
      window.speechSynthesis.cancel();
      setSpeaking(false);
    }
  }, [ttsSupported]);

  const speak = useCallback(
    (text: string) => {
      if (!options.voiceEnabled || !ttsSupported || !text.trim()) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text.slice(0, 600));
      utterance.lang = options.language === 'hi-IN' ? 'hi-IN' : 'en-IN';
      const voice = availableVoices.find((v) => v.voiceURI === selectedVoiceUri);
      if (voice) utterance.voice = voice;
      utterance.onstart = () => setSpeaking(true);
      utterance.onend = () => setSpeaking(false);
      utterance.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utterance);
    },
    [options.voiceEnabled, options.language, ttsSupported, availableVoices, selectedVoiceUri]
  );

  const startListening = useCallback(() => {
    setVoiceError(null);
    if (!SpeechRecConstructor) {
      setVoiceError('Browser speech recognition is unavailable in this webview. Use text input or native Windows/Android clients.');
      return;
    }
    stopSpeaking();
    try {
      const rec = new SpeechRecConstructor();
      rec.lang = options.language === 'hi-IN' ? 'hi-IN' : 'en-IN';
      rec.interimResults = true;
      rec.continuous = false;

      rec.onresult = (event) => {
        let transcript = '';
        let isFinal = false;
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          transcript += item[0].transcript;
          if (item.isFinal) isFinal = true;
        }
        setInterimText(transcript);
        if (isFinal && transcript.trim()) {
          const clean = transcript.trim();
          setHistory((prev) => [
            { id: crypto.randomUUID(), text: clean, lang: options.language, ts: new Date().toISOString() },
            ...prev.slice(0, 19),
          ]);
          setInterimText('');
          options.onTranscript(clean);
        }
      };

      rec.onerror = (ev) => {
        setVoiceError(ev.error === 'not-allowed' ? 'Microphone permission denied.' : `Speech input error: ${ev.error || 'unknown'}`);
        setListening(false);
      };

      rec.onend = () => {
        setListening(false);
      };

      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch {
      setVoiceError('Could not initialize microphone capture.');
      setListening(false);
    }
  }, [SpeechRecConstructor, options, stopSpeaking]);

  const stopListening = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    setListening(false);
  }, []);

  return {
    listening,
    speaking,
    interimText,
    voiceError,
    history,
    speechSupported,
    ttsSupported,
    availableVoices,
    selectedVoiceUri,
    setSelectedVoiceUri,
    startListening,
    stopListening,
    speak,
    stopSpeaking,
  };
}
