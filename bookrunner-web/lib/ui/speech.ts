"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// The browser's speech-to-text (Chrome, Edge, Safari). Firefox has none, so the mic is hidden there.
interface RecognitionResultLike {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEventLike {
  results: ArrayLike<RecognitionResultLike>;
}
export interface RecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: RecognitionEventLike) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

export function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export type SpeechProblem = "no_speech" | "blocked" | "failed";

interface Handlers {
  onText: (text: string) => void;
  onProblem: (problem: SpeechProblem) => void;
}

const tidy = (s: string) => s.replace(/\s+/g, " ").trim();

// Hold to talk: start() on press, stop() on release. Each press is its own session, and its words
// arrive when that session ends. A session that is still finishing after release never blocks or
// switches off the next press.
export function useHoldToTalk({ onText, onProblem }: Handlers) {
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState("");
  const current = useRef<RecognitionLike | null>(null);
  const live = useRef(new Set<RecognitionLike>());
  const mounted = useRef(true);
  const handlers = useRef({ onText, onProblem });
  handlers.current = { onText, onProblem };

  // Checked after mount so the server render and the first browser render match.
  useEffect(() => setSupported(getRecognitionCtor() !== null), []);
  useEffect(() => {
    mounted.current = true;
    const sessions = live.current;
    return () => {
      mounted.current = false;
      for (const r of sessions) r.abort();
      sessions.clear();
    };
  }, []);

  const start = useCallback(() => {
    const Ctor = getRecognitionCtor();
    if (!Ctor || current.current) return;
    const r = new Ctor();
    r.continuous = true;
    r.interimResults = true;
    r.lang = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
    const heard = { final: "", pending: "", error: null as string | null };

    r.onresult = (e) => {
      let final = "";
      let pending = "";
      for (let i = 0; i < e.results.length; i++) {
        const piece = e.results[i][0]?.transcript ?? "";
        if (e.results[i].isFinal) final += piece;
        else pending += piece;
      }
      heard.final = final;
      heard.pending = pending;
      if (current.current === r) setInterim(tidy(final + " " + pending));
    };
    r.onerror = (e) => {
      heard.error = e.error;
    };
    r.onend = () => {
      live.current.delete(r);
      if (current.current === r) {
        current.current = null;
        setListening(false);
        setInterim("");
      }
      if (!mounted.current) return;
      // Keep finished words and any last words the engine hadn't finalized yet.
      const words = tidy(heard.final + " " + heard.pending);
      const error = heard.error;
      if (words) handlers.current.onText(words);
      else if (error === "not-allowed" || error === "service-not-allowed" || error === "audio-capture") handlers.current.onProblem("blocked");
      else if (!error || error === "no-speech" || error === "aborted") handlers.current.onProblem("no_speech");
      else handlers.current.onProblem("failed");
    };

    current.current = r;
    live.current.add(r);
    setListening(true);
    try {
      r.start();
    } catch {
      current.current = null;
      live.current.delete(r);
      setListening(false);
      handlers.current.onProblem("failed");
    }
  }, []);

  // Release: the session finishes in the background and hands over its words from onend.
  const stop = useCallback(() => {
    const r = current.current;
    if (!r) return;
    current.current = null;
    setListening(false);
    setInterim("");
    try {
      r.stop();
    } catch {
      live.current.delete(r);
      handlers.current.onProblem("failed");
    }
  }, []);

  return { supported, listening, interim, start, stop };
}
