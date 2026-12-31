import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  QrCode,
  KeyRound,
  Camera,
  ImagePlus,
  Search,
  MapPin,
  Loader2,
  AlertCircle,
  CheckCircle2,
  ShieldCheck,
  Download,
  Smartphone,
  Sparkles,
  X,
  Lock,
  ExternalLink,
  ArrowLeft,
  ClipboardPaste,
  School,
} from 'lucide-react';
import { describeError } from '@shared/errors';
import { parsePronoteUrl } from '@shared/school-search';
import type {
  AuthResult,
  SchoolSearchResult,
  SecurityChallengeDTO,
  StudentProfile,
} from '@shared/types';
import type { LoginNotice } from '@/hooks/useSchoolData';
import {
  decodeQRFromImageBlob,
  parsePronoteQRText,
  scanVideoForQR,
  type PronoteQRPayload,
} from '@/utils/qr';
import {
  getWebRememberMe,
  hasSavedWebSession,
  inspectWebSchool,
  setWebRememberMe,
  type WebSchool,
} from '../webPronoteBridge';

interface WebLoginViewProps {
  /** Pourquoi l'élève se retrouve ici : session expirée, code PIN demandé… */
  notice?: LoginNotice | null;
  onAuthenticated: (profile: StudentProfile) => void;
}

const FIELD_CLASS =
  'w-full px-3.5 py-2.5 rounded-xl bg-[#08080D] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-accent';

export const WebLoginView: React.FC<WebLoginViewProps> = ({ notice, onAuthenticated }) => {
  /** 'pick' : choix de l'établissement · 'qr' : QR Code (avec ou sans établissement) · 'direct' : identifiants */
  const [step, setStep] = useState<'pick' | 'qr' | 'direct'>('pick');

  // Établissement
  const [schoolQuery, setSchoolQuery] = useState('');
  const [schoolResults, setSchoolResults] = useState<SchoolSearchResult[]>([]);
  const [searchingSchools, setSearchingSchools] = useState(false);
  const [inspectingSchool, setInspectingSchool] = useState(false);
  const [selectedSchool, setSelectedSchool] = useState<WebSchool | null>(null);

  // QR Code
  const [qrData, setQrData] = useState<PronoteQRPayload | null>(null);
  const [showManualJson, setShowManualJson] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [pin, setPin] = useState('');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pinInputRef = useRef<HTMLInputElement | null>(null);

  // Identifiants directs
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(getWebRememberMe);

  // Commun
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(notice?.error ?? null);
  const [challenge, setChallenge] = useState<SecurityChallengeDTO | null>(notice?.challenge ?? null);
  const [challengePin, setChallengePin] = useState('');
  const [challengeDevice, setChallengeDevice] = useState('Noctis Web');

  const acceptQr = useCallback((payload: PronoteQRPayload) => {
    setQrData(payload);
    setError(null);
    setTimeout(() => pinInputRef.current?.focus(), 60);
  }, []);

  const readQrImage = useCallback(
    async (image: Blob) => {
      setError(null);
      const found = await decodeQRFromImageBlob(image);
      if (found) acceptQr(found);
      else setError('Aucun QR Code PRONOTE lisible sur cette image. Recadre autour du QR Code et réessaie.');
    },
    [acceptQr]
  );

  // Ctrl+V direct d'une capture d'écran (Win+Shift+S)
  useEffect(() => {
    if (step !== 'qr') return;
    const onPaste = (e: ClipboardEvent) => {
      const image = Array.from(e.clipboardData?.items ?? [])
        .find((item) => item.type.startsWith('image/'))
        ?.getAsFile();
      if (image) {
        e.preventDefault();
        void readQrImage(image);
        return;
      }
      const parsed = parsePronoteQRText(e.clipboardData?.getData('text/plain') ?? '');
      if (parsed) {
        e.preventDefault();
        acceptQr(parsed);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [step, acceptQr, readQrImage]);

  useEffect(() => {
    if (!cameraOpen) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let stopScan = () => {};
    void (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('', 'NotFoundError');
        const opened = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
        });
        if (cancelled) {
          // Refermée pendant la demande d'autorisation : ne pas laisser la caméra allumée
          opened.getTracks().forEach((track) => track.stop());
          return;
        }
        stream = opened;
        const video = videoRef.current!;
        video.srcObject = stream;
        await video.play().catch(() => {});
        if (cancelled) return;
        stopScan = scanVideoForQR(video, (payload) => {
          setCameraOpen(false);
          acceptQr(payload);
        });
      } catch (err) {
        if (cancelled) return;
        setCameraOpen(false);
        setCameraError(
          err instanceof DOMException && err.name === 'NotFoundError'
            ? "Aucune caméra détectée sur cet appareil. Fais une capture d'écran (Win+Shift+S), puis clique sur « Coller » ou « Importer »."
            : 'Accès à la caméra refusé par le navigateur. Autorise-la, ou utilise « Coller » / « Importer ».'
        );
      }
    })();
    return () => {
      cancelled = true;
      stopScan();
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [cameraOpen, acceptQr]);

  const typedUrl = parsePronoteUrl(schoolQuery);

  // Recherche d'établissement pendant la frappe
  useEffect(() => {
    const q = schoolQuery.trim();
    if (step !== 'pick' || q.length < 2 || parsePronoteUrl(q)) {
      setSchoolResults([]);
      setSearchingSchools(false);
      return;
    }
    let cancelled = false;
    setSearchingSchools(true);
    const timer = setTimeout(async () => {
      const list = await window.pronoteAPI.auth.searchSchools(q).catch(() => []);
      if (cancelled) return;
      setSchoolResults(list);
      setSearchingSchools(false);
    }, 320);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [schoolQuery, step]);

  const selectSchool = async (name: string, url: string) => {
    setError(null);
    setInspectingSchool(true);
    const info = await inspectWebSchool(url).catch((err: unknown) => {
      setError(describeError(err));
      return null;
    });
    setSelectedSchool({ name: info?.name || name, url, casHost: info?.casHost });
    setStep(info?.casHost ? 'qr' : 'direct');
    setInspectingSchool(false);
  };

  const submitSchool = (e: React.FormEvent) => {
    e.preventDefault();
    if (typedUrl) void selectSchool(typedUrl.replace(/^https?:\/\//, ''), typedUrl);
    else if (schoolResults.length === 1) void selectSchool(schoolResults[0].name, schoolResults[0].url);
  };

  const pasteFromClipboard = async () => {
    setError(null);
    setCameraError(null);
    try {
      for (const item of await navigator.clipboard.read()) {
        const imageType = item.types.find((type) => type.startsWith('image/'));
        if (imageType) return void readQrImage(await item.getType(imageType));
      }
      const parsed = parsePronoteQRText(await navigator.clipboard.readText());
      if (parsed) return acceptQr(parsed);
      setError(
        "Aucune capture de QR Code dans ton presse-papiers. Fais d'abord Win + Shift + S sur le QR Code, puis clique ici (ou Ctrl + V)."
      );
    } catch {
      setError("Appuie directement sur Ctrl + V pour coller ta capture d'écran.");
    }
  };

  /** Toute connexion passe ici : une erreur imprévue ne laisse jamais le bouton bloqué. */
  const attempt = async (login: () => Promise<AuthResult>) => {
    setError(null);
    setSubmitting(true);
    const res = await login().catch(
      (err: unknown): AuthResult => ({ ok: false, error: describeError(err) })
    );
    setSubmitting(false);
    if (res.ok && res.profile) onAuthenticated(res.profile);
    else if (res.challenge?.required) setChallenge(res.challenge);
    else setError(res.error || 'Connexion impossible. Vérifie tes informations.');
  };

  const submitQr = (e: React.FormEvent) => {
    e.preventDefault();
    if (qrData) void attempt(() => window.pronoteAPI.auth.loginQR({ qr: qrData, pin }));
  };

  const submitCredentials = (e: React.FormEvent) => {
    e.preventDefault();
    const url = selectedSchool?.url;
    if (url) void attempt(() => window.pronoteAPI.auth.loginCredentials({ url, username, password }));
  };

  const submitChallenge = (e: React.FormEvent) => {
    e.preventDefault();
    void attempt(() =>
      window.pronoteAPI.auth.completeSecurityChallenge({
        pin: challengePin,
        deviceName: challengeDevice,
      })
    );
  };

  const openStep = (next: 'qr' | 'direct') => {
    setCameraOpen(false);
    setCameraError(null);
    setError(null);
    setStep(next);
  };

  const backToSchools = () => {
    setCameraOpen(false);
    setCameraError(null);
    setStep('pick');
    setSelectedSchool(null);
    setError(null);
    setQrData(null);
    setPin('');
    setPassword('');
  };

  const errorBanner = error && (
    <div
      role="alert"
      className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/30 text-xs text-rose-200 flex items-start gap-2"
    >
      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
      <span>{error}</span>
    </div>
  );

  const rememberToggle = (
    <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-white/[0.03] border border-white/[0.07] cursor-pointer select-none">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-zinc-100">Rester connecté sur cet appareil</div>
        <div className="text-[10.5px] text-zinc-400">
          Tu ne te connectes qu'une seule fois (décoche sur un PC partagé).
        </div>
      </div>
      <input
        type="checkbox"
        checked={rememberMe}
        onChange={(e) => {
          setRememberMe(e.target.checked);
          setWebRememberMe(e.target.checked);
        }}
        className="w-4 h-4 accent-[rgb(var(--accent-rgb))] rounded shrink-0"
      />
    </label>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto obsidian-glow bg-[#060608] flex flex-col">
      <div className="flex-1 w-full max-w-xl mx-auto px-4 py-7 sm:py-11 flex flex-col justify-center">
        {/* Hero Brand */}
        <div className="text-center mb-6">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-br from-accent/90 to-accent/35 border border-white/15 shadow-glow flex items-center justify-center mb-3.5">
            <span className="text-2xl font-black text-white leading-none">N</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
            Connexion à Noctis Web
          </h1>
          <p className="text-xs sm:text-sm text-zinc-400 mt-1.5 max-w-md mx-auto">
            Choisis ton lycée ou collège — Noctis détecte automatiquement la meilleure méthode de
            connexion.
          </p>
        </div>

        {/* Main Card */}
        <div
          onDragOver={(e) => {
            if (step === 'qr') {
              e.preventDefault();
              setDragOver(true);
            }
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            if (step === 'qr') {
              e.preventDefault();
              setDragOver(false);
              const file = e.dataTransfer.files[0];
              if (file) void readQrImage(file);
            }
          }}
          className={`rounded-3xl bg-[#0D0D14] border p-5 sm:p-6 shadow-2xl space-y-5 transition-colors ${
            dragOver ? 'border-accent ring-2 ring-accent/30' : 'border-white/[0.08]'
          }`}
        >
          {challenge ? (
            /* ===== 2FA CHALLENGE ===== */
            <form onSubmit={submitChallenge} className="space-y-4">
              <div className="flex items-center gap-2.5 text-sm font-bold text-white">
                <ShieldCheck className="w-5 h-5 text-accent" />
                <span>Validation de sécurité PRONOTE</span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                {challenge.message ||
                  'Ton établissement demande une confirmation avant d’ouvrir cette session.'}
              </p>

              {challenge.shouldEnterPIN && (
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Code PIN PRONOTE (4 chiffres)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={challengePin}
                    onChange={(e) => setChallengePin(e.target.value)}
                    placeholder="••••"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-[#08080D] border border-white/[0.1] text-sm text-white tracking-widest focus:outline-none focus:border-accent"
                  />
                </div>
              )}

              {challenge.shouldEnterSource && (
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Nom de cet appareil
                  </label>
                  <input
                    type="text"
                    maxLength={30}
                    value={challengeDevice}
                    onChange={(e) => setChallengeDevice(e.target.value)}
                    className={FIELD_CLASS}
                  />
                </div>
              )}

              {errorBanner}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setChallenge(null);
                    setError(null);
                  }}
                  className="px-4 py-2.5 rounded-xl bg-white/[0.06] text-xs font-semibold text-zinc-300 hover:text-white"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 py-2.5 rounded-xl bg-accent text-black text-xs font-bold flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                  Valider et ouvrir Noctis
                </button>
              </div>
            </form>
          ) : step === 'pick' ? (
            /* ===== STEP 1: CHOOSE YOUR SCHOOL ===== */
            <div className="space-y-4">
              <form onSubmit={submitSchool} className="space-y-2.5">
                <label className="block text-xs font-semibold text-zinc-200">
                  1. Recherche ton collège ou lycée (nom, ville, code postal ou URL PRONOTE)
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    autoFocus
                    disabled={inspectingSchool}
                    spellCheck={false}
                    autoCorrect="off"
                    autoCapitalize="off"
                    value={schoolQuery}
                    onChange={(e) => {
                      setSchoolQuery(e.target.value);
                      setError(null);
                    }}
                    placeholder="Ex : Lyon, 69001, Lycée Victor Hugo…"
                    className="w-full pl-10 pr-10 py-3 rounded-xl bg-[#08080D] border border-white/[0.12] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-accent"
                  />
                  {searchingSchools || inspectingSchool ? (
                    <Loader2 className="w-4 h-4 text-accent animate-spin absolute right-3.5 top-1/2 -translate-y-1/2" />
                  ) : schoolQuery.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setSchoolQuery('')}
                      aria-label="Effacer"
                      className="text-zinc-500 hover:text-zinc-200 absolute right-3.5 top-1/2 -translate-y-1/2"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  ) : null}
                </div>

                {inspectingSchool && (
                  <div className="p-3 rounded-xl bg-accent/10 border border-accent/25 text-xs text-accent flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                    <span>Détection du portail ENT / PRONOTE de ton établissement…</span>
                  </div>
                )}

                {typedUrl && !inspectingSchool && (
                  <button
                    type="submit"
                    className="w-full py-2.5 rounded-xl bg-accent text-black text-xs font-bold hover:opacity-90"
                  >
                    Continuer avec cette adresse PRONOTE →
                  </button>
                )}

                {schoolResults.length > 0 && !inspectingSchool && (
                  <div className="max-h-60 overflow-y-auto rounded-2xl bg-[#08080D] border border-white/[0.08] divide-y divide-white/[0.05]">
                    {schoolResults.map((s) => (
                      <button
                        key={s.url}
                        type="button"
                        onClick={() => selectSchool(s.name, s.url)}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-accent/10 flex items-center justify-between gap-2.5 transition-colors"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white truncate">{s.name}</div>
                          <div className="text-[11px] text-zinc-500 truncate">
                            {s.postalCode} · {s.url.replace(/^https?:\/\//, '')}
                          </div>
                        </div>
                        <MapPin className="w-4 h-4 text-accent shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                {schoolQuery.trim().length >= 2 &&
                  !typedUrl &&
                  !searchingSchools &&
                  !inspectingSchool &&
                  schoolResults.length === 0 && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-[#08080D] border border-white/[0.06] text-xs text-zinc-400">
                      Aucun établissement PRONOTE trouvé pour « {schoolQuery.trim()} ». Essaie avec
                      le nom du lycée/collège ou son code postal.
                    </div>
                  )}
              </form>

              {errorBanner}
              {/* Coupure réseau au démarrage : la connexion enregistrée reste valable */}
              {error && hasSavedWebSession() && (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="w-full py-2.5 rounded-xl bg-accent/15 hover:bg-accent/25 border border-accent/30 text-xs font-semibold text-accent"
                >
                  Réessayer avec ma session enregistrée
                </button>
              )}

              <div className="relative flex items-center py-1">
                <div className="flex-1 border-t border-white/[0.07]" />
                <span className="px-3 text-[11px] text-zinc-500">ou</span>
                <div className="flex-1 border-t border-white/[0.07]" />
              </div>

              <button
                type="button"
                onClick={() => openStep('qr')}
                className="w-full py-2.5 px-4 rounded-xl bg-white/[0.05] hover:bg-white/[0.09] border border-white/[0.09] text-xs font-semibold text-zinc-200 flex items-center justify-center gap-2 transition-colors"
              >
                <QrCode className="w-4 h-4 text-accent" />
                <span>J'ai déjà mon QR Code PRONOTE</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => attempt(() => window.pronoteAPI.auth.loginDemo())}
                className="w-full text-[11.5px] text-zinc-400 hover:text-white flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {submitting ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                )}
                <span>Essayer avec le compte de démonstration PRONOTE</span>
              </button>
            </div>
          ) : step === 'qr' ? (
            /* ===== STEP 2A: ENT DETECTED -> OPEN ENT + INSTANT QR PASTE/UPLOAD/SCAN ===== */
            <form onSubmit={submitQr} className="space-y-4">
              {/* Top School Header + Back */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
                <button
                  type="button"
                  onClick={backToSchools}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Changer</span>
                </button>
                {selectedSchool ? (
                  <div className="flex items-center gap-1.5 min-w-0">
                    <School className="w-3.5 h-3.5 text-accent shrink-0" />
                    <span className="text-xs font-bold text-white truncate">
                      {selectedSchool.name}
                    </span>
                  </div>
                ) : (
                  <span className="text-xs font-bold text-white inline-flex items-center gap-1.5">
                    <QrCode className="w-3.5 h-3.5 text-accent" />
                    Connexion par QR Code
                  </span>
                )}
              </div>

              {/* Step 1: Open School ENT directly (when ENT school selected) */}
              {selectedSchool && (
                <div className="p-3.5 rounded-2xl bg-accent/[0.08] border border-accent/25 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      Étape 1 · Ouvre ton ENT ({selectedSchool.casHost || 'PRONOTE'})
                    </span>
                    {selectedSchool.casHost && (
                      <span className="px-2 py-0.5 rounded-full bg-accent/20 text-accent text-[10px] font-bold">
                        ENT détecté
                      </span>
                    )}
                  </div>
                  <p className="text-[11.5px] text-zinc-300 leading-relaxed">
                    Connecte-toi sur ton ENT, clique sur l'icône{' '}
                    <strong className="text-white">QR Code</strong> en haut de PRONOTE et choisis 4
                    chiffres (ex. <code className="px-1 py-0.5 rounded bg-black/40">0000</code>).
                  </p>
                  <a
                    href={`${selectedSchool.url}/eleve.html`}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full py-2.5 px-4 rounded-xl bg-accent text-black text-xs font-bold flex items-center justify-center gap-2 shadow-glow hover:opacity-90 transition-opacity"
                  >
                    <span>Ouvrir mon ENT / PRONOTE</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              )}

              {/* Step 2: Paste / Upload / Scan QR Code */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    {selectedSchool ? 'Étape 2 · Donne le QR Code à Noctis' : 'QR Code PRONOTE'}
                  </span>
                  <span className="hidden sm:inline-flex items-center gap-1 text-[10.5px] text-accent">
                    <ClipboardPaste className="w-3 h-3" />
                    Ctrl+V accepté !
                  </span>
                </div>

                {!qrData ? (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={pasteFromClipboard}
                        className="py-2.5 px-2.5 rounded-xl bg-accent/15 hover:bg-accent/25 border border-accent/35 text-xs font-semibold text-white flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors"
                      >
                        <ClipboardPaste className="w-4 h-4 text-accent shrink-0" />
                        <span>Coller</span>
                      </button>
                      <label className="cursor-pointer py-2.5 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-white flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors">
                        <ImagePlus className="w-4 h-4 text-accent shrink-0" />
                        <span>Importer</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void readQrImage(file);
                            e.target.value = '';
                          }}
                        />
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setError(null);
                          setCameraError(null);
                          setCameraOpen((open) => !open);
                        }}
                        className="py-2.5 px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.1] border border-white/[0.1] text-xs font-semibold text-white flex flex-col sm:flex-row items-center justify-center gap-1.5 transition-colors"
                      >
                        <Camera className="w-4 h-4 text-accent shrink-0" />
                        <span>{cameraOpen ? 'Fermer' : 'Caméra'}</span>
                      </button>
                    </div>

                    <p className="text-[11px] text-zinc-400 text-center hidden sm:block">
                      Astuce rapide sur PC : fais{' '}
                      <kbd className="px-1.5 py-0.5 rounded bg-white/[0.08] text-zinc-200 font-mono text-[10px]">
                        Win + Shift + S
                      </kbd>{' '}
                      sur le QR Code puis{' '}
                      <kbd className="px-1.5 py-0.5 rounded bg-white/[0.08] text-zinc-200 font-mono text-[10px]">
                        Ctrl + V
                      </kbd>{' '}
                      directement ici (ou glisse l'image).
                    </p>

                    {cameraError && (
                      <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/25 text-[11.5px] text-amber-200">
                        {cameraError}
                      </div>
                    )}

                    {cameraOpen && (
                      <div className="relative rounded-2xl overflow-hidden bg-black border border-accent/40 aspect-square max-h-64 mx-auto">
                        <video
                          ref={videoRef}
                          playsInline
                          muted
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                          <div className="w-44 h-44 rounded-2xl border-2 border-accent shadow-glow" />
                        </div>
                        <button
                          type="button"
                          onClick={() => setCameraOpen(false)}
                          aria-label="Fermer la caméra"
                          className="absolute top-2.5 right-2.5 p-1.5 rounded-lg bg-black/70 text-white"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                      <button
                        type="button"
                        onClick={() => setShowManualJson((v) => !v)}
                        className="text-[11px] text-zinc-500 hover:text-zinc-300 underline underline-offset-2"
                      >
                        {showManualJson ? 'Masquer JSON' : 'Coller le JSON manuellement'}
                      </button>
                      {selectedSchool && (
                        <button
                          type="button"
                          onClick={() => openStep('direct')}
                          className="text-[11px] text-zinc-500 hover:text-zinc-300 underline underline-offset-2"
                        >
                          Essayer par identifiants directs
                        </button>
                      )}
                    </div>

                    {showManualJson && (
                      <textarea
                        rows={3}
                        onChange={(e) => {
                          const parsed = parsePronoteQRText(e.target.value);
                          if (parsed) acceptQr(parsed);
                        }}
                        placeholder='{"jeton":"...","login":"...","url":"https://..."}'
                        className="w-full p-3 rounded-xl bg-[#08080D] border border-white/[0.1] text-xs font-mono text-zinc-200 focus:outline-none focus:border-accent"
                      />
                    )}
                  </div>
                ) : (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-emerald-200">
                          QR Code PRONOTE prêt !
                        </div>
                        <div className="text-[11px] text-emerald-300/80 truncate">
                          {qrData.url.replace(/^https?:\/\//, '')}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setQrData(null)}
                      className="px-2.5 py-1 rounded-lg bg-white/[0.06] text-[11px] text-zinc-300 hover:text-white shrink-0"
                    >
                      Changer
                    </button>
                  </div>
                )}
              </div>

              {/* 4-digit PIN */}
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Code PIN à 4 chiffres choisi sur PRONOTE
                </label>
                <input
                  ref={pinInputRef}
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={pin}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="Ex : 0000"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#08080D] border border-white/[0.1] text-sm text-white tracking-[0.3em] font-semibold focus:outline-none focus:border-accent"
                />
              </div>

              {rememberToggle}

              {errorBanner}

              <button
                type="submit"
                disabled={submitting || !qrData || pin.length !== 4}
                className="w-full py-3 rounded-xl bg-accent text-black text-sm font-bold flex items-center justify-center gap-2 shadow-glow hover:opacity-90 disabled:opacity-45 transition-opacity"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Connexion en cours…
                  </>
                ) : (
                  'Se connecter à mon PRONOTE'
                )}
              </button>
            </form>
          ) : (
            /* ===== STEP 2B: NON-ENT SCHOOL -> DIRECT CREDENTIALS ===== */
            <form onSubmit={submitCredentials} className="space-y-4">
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/[0.07]">
                <button
                  type="button"
                  onClick={backToSchools}
                  className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Changer</span>
                </button>
                <div className="flex items-center gap-1.5 min-w-0">
                  <KeyRound className="w-3.5 h-3.5 text-accent shrink-0" />
                  <span className="text-xs font-bold text-white truncate">
                    {selectedSchool?.name}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Identifiant élève
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Identifiant"
                    className={FIELD_CLASS}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                    Mot de passe
                  </label>
                  <input
                    type="password"
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className={FIELD_CLASS}
                  />
                </div>
              </div>

              {rememberToggle}
              {errorBanner}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3 rounded-xl bg-accent text-black text-sm font-bold flex items-center justify-center gap-2 shadow-glow hover:opacity-90 disabled:opacity-45 transition-opacity"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Connexion en cours…
                  </>
                ) : (
                  'Se connecter'
                )}
              </button>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => openStep('qr')}
                  className="text-[11px] text-zinc-500 hover:text-zinc-300 underline underline-offset-2"
                >
                  Ou me connecter par QR Code PRONOTE
                </button>
              </div>
            </form>
          )}
        </div>

        {/* Download App & iPhone Notice */}
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <a
            href="./download.html"
            className="p-3.5 rounded-2xl bg-[#0D0D14] hover:bg-[#13131E] border border-white/[0.08] flex items-center gap-3 transition-colors"
          >
            <div className="w-9 h-9 rounded-xl bg-accent/15 border border-accent/30 text-accent flex items-center justify-center shrink-0">
              <Download className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white">Télécharger Noctis</div>
              <div className="text-[11px] text-zinc-400">
                Windows (.exe) & Android (.apk) avec connexion ENT automatique & mode hors ligne
              </div>
            </div>
          </a>

          <div className="p-3.5 rounded-2xl bg-[#0D0D14] border border-white/[0.06] flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/[0.05] border border-white/[0.08] text-zinc-300 flex items-center justify-center shrink-0">
              <Smartphone className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold text-white">Sur iPhone ?</div>
              <div className="text-[11px] text-zinc-400">
                Pas d'app iOS dédiée — sur Safari, fais{' '}
                <strong className="text-zinc-200">Partager → Sur l'écran d'accueil</strong>.
              </div>
            </div>
          </div>
        </div>

        {/* Privacy & Legal Footer */}
        <footer className="mt-6 pt-4 border-t border-white/[0.06] text-center space-y-1.5 text-[11px] text-zinc-500">
          <div className="inline-flex items-center justify-center gap-1.5 text-zinc-400">
            <Lock className="w-3 h-3 text-emerald-400" />
            <span>
              Aucun mot de passe stocké sur nos serveurs · Reconnexion locale uniquement sur ton appareil
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            <span>Client open-source non affilié à Index-Éducation (PRONOTE®)</span>
            <span>·</span>
            <a
              href="./legal.html"
              className="text-zinc-300 hover:text-white underline underline-offset-2"
            >
              Mentions légales & Confidentialité
            </a>
            <span>·</span>
            <a
              href="https://github.com/Tipiltheglitcher/Noctis"
              target="_blank"
              rel="noreferrer"
              className="text-zinc-300 hover:text-white inline-flex items-center gap-1"
            >
              GitHub <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </footer>
      </div>
    </div>
  );
};
