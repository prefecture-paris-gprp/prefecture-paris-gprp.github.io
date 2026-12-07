// Téléphone de Jean : verrouillage, SMS, appels, contacts, messagerie vocale, notes, galerie.
import { useState } from 'react';
import { ArrowLeft, Delete, Image, Lock, MessageCircle, Mic, NotebookPen, Pause, Phone as PhoneIcon, Play, Users } from 'lucide-react';
import { useHunt } from '../ctx';
import { Art } from '../Art';
import { Hints, Puzzle, useSolve } from '../Puzzle';
import { speak, stopSpeech } from '../sound';
import { useViewed } from '../useViewed';

interface PhoneDoc {
  sms: { with: string; msgs: [number, string][] }[]; calls: [string, string, string][]; contacts: [string, string][];
  voicemail: { from: string; at: string; x: string }; notes: string[]; gallery: { art: string; caption: string; plate?: string }[];
}
type App = 'home' | 'sms' | 'calls' | 'contacts' | 'voice' | 'notes' | 'gallery';

export function Phone() {
  const h = useHunt();
  const unlocked = h.isDone('p_pin');
  return (
    <div className="jb-phone"><div className="jb-screen jb-screen-crack">
      <div className="flex justify-between px-5 pt-2 text-[11px] text-white/80"><span>23:47</span><span>▂▄▆ 4 % 🔋</span></div>
      {unlocked ? <Unlocked /> : <LockScreen />}
    </div></div>
  );
}

function Keypad({ k, onDone }: { k: string; onDone?: () => void }) {
  const h = useHunt();
  const n = h.node(k);
  const len = Number(n?.content.length ?? 4);
  const [code, setCode] = useState('');
  const s = useSolve(k);
  const press = async (d: string) => {
    if (s.busy) return;
    const next = (code + d).slice(0, len);
    setCode(next);
    if (next.length === len) { const ok = await s.submit(next); setCode(''); if (ok) onDone?.(); }
  };
  return (
    <div className="flex flex-col items-center">
      <div key={s.shake} className={`my-4 flex gap-3 ${s.shake ? 'jb-shake' : ''}`}>
        {Array.from({ length: len }, (_, i) => <span key={i} className={`h-3.5 w-3.5 rounded-full border-2 border-white ${i < code.length ? 'bg-white' : ''}`} />)}
      </div>
      {s.msg && !s.msg.ok && <p className="mb-2 px-4 text-center text-xs text-[#ffb3c0]">{s.msg.text}</p>}
      <div className="grid grid-cols-3 gap-3">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => <button key={d} type="button" className="jb-key" onClick={() => void press(d)}>{d}</button>)}
        <span /><button type="button" className="jb-key" onClick={() => void press('0')}>0</button>
        <button type="button" className="jb-key !bg-transparent" aria-label="Effacer" onClick={() => setCode((c) => c.slice(0, -1))}><Delete className="h-6 w-6" /></button>
      </div>
      <div className="mt-2 w-full px-4 text-white"><Hints k={k} /></div>
    </div>
  );
}

function LockScreen() {
  return (
    <div className="flex flex-1 flex-col items-center overflow-auto px-3 pb-4 pt-6 text-white">
      <Lock className="h-6 w-6 opacity-80" />
      <p className="mt-2 text-4xl font-light">23:47</p>
      <p className="text-xs opacity-70">jeudi · 7 appels manqués (Odile)</p>
      <p className="mt-4 text-sm">Saisissez le code</p>
      <Keypad k="p_pin" />
    </div>
  );
}

function Unlocked() {
  const h = useHunt();
  const [app, setApp] = useState<App>('home');
  const d = h.node('d_telephone');
  useViewed('d_telephone');
  if (!d?.open) return null;
  const doc = d.content as unknown as PhoneDoc;
  const apps: [App, string, typeof MessageCircle, string][] = [
    ['sms', 'Messages', MessageCircle, 'bg-green-500'], ['calls', 'Appels', PhoneIcon, 'bg-emerald-600'], ['contacts', 'Contacts', Users, 'bg-slate-500'],
    ['voice', 'Messagerie', Mic, 'bg-rose-500'], ['notes', 'Notes', NotebookPen, 'bg-amber-500'], ['gallery', 'Galerie', Image, 'bg-sky-500'],
  ];
  if (app === 'home') return (
    <div className="grid grid-cols-3 content-start gap-x-2 gap-y-5 px-4 pt-8">
      {apps.map(([a, label, I, bg]) => (
        <button key={a} type="button" className="jb-app relative" onClick={() => setApp(a)}>
          <span className={bg}><I className="h-6 w-6" /></span><span>{label}</span>
          {a === 'gallery' && !h.isDone('p_plaque') && <span className="jb-dot" />}
          {a === 'sms' && h.node('p_sms_cercle')?.open && !h.isDone('p_sms_cercle') && <span className="jb-dot" />}
        </button>
      ))}
    </div>
  );
  const title = apps.find((x) => x[0] === app)?.[1];
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-white text-[#111]">
      <div className="flex items-center gap-2 border-b px-3 py-2 text-sm font-semibold">
        <button type="button" onClick={() => setApp('home')} aria-label="Accueil" className="rounded p-1 hover:bg-gray-100"><ArrowLeft className="h-4 w-4" /></button>{title}
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-3 text-sm">
        {app === 'sms' && <Sms doc={doc} />}
        {app === 'calls' && doc.calls.map(([who, kind, at], i) => (
          <div key={i} className="flex justify-between border-b py-2"><span><b className={kind.startsWith('manqué') ? 'text-red-600' : ''}>{who}</b><br /><span className="text-xs text-gray-500">{kind}</span></span><span className="text-xs text-gray-500">{at}</span></div>))}
        {app === 'contacts' && doc.contacts.map(([who, note]) => (
          <div key={who} className="border-b py-2"><b>{who}</b><p className="text-xs text-gray-500">{note}</p></div>))}
        {app === 'voice' && <Voicemail v={doc.voicemail} />}
        {app === 'notes' && doc.notes.map((n, i) => <p key={i} className="mb-2 rounded-lg bg-amber-50 p-2">{n}</p>)}
        {app === 'gallery' && <Gallery doc={doc} />}
      </div>
    </div>
  );
}

function Sms({ doc }: { doc: PhoneDoc }) {
  const h = useHunt();
  const [t, setT] = useState<number | 'cercle' | null>(null);
  const cercle = h.node('d_sms_cercle');
  useViewed(t === 'cercle' && cercle?.open ? 'd_sms_cercle' : null);
  if (t === null) return (
    <div>
      {doc.sms.map((th, i) => (
        <button key={th.with} type="button" onClick={() => setT(i)} className="block w-full border-b py-2 text-left"><b>{th.with}</b><p className="truncate text-xs text-gray-500">{th.msgs[th.msgs.length - 1]?.[1]}</p></button>))}
      {h.node('p_sms_cercle')?.open && (
        <button type="button" onClick={() => setT('cercle')} className="flex w-full items-center gap-2 border-b py-2 text-left"><Lock className="h-4 w-4 text-gray-500" /><span><b>Le Cercle</b><p className="text-xs text-gray-500">{cercle?.open ? 'Fil déverrouillé' : 'Fil protégé'}</p></span></button>)}
    </div>
  );
  const back = <button type="button" onClick={() => setT(null)} className="mb-2 text-xs text-blue-600">← Conversations</button>;
  if (t === 'cercle') {
    if (!cercle?.open) return <div>{back}<div className="rounded-lg bg-gray-900 p-3 text-white"><Puzzle k="p_sms_cercle" /></div></div>;
    const c = cercle.content as { with: string; note: string; msgs: [string, string][] };
    return (
      <div className="flex flex-col gap-1.5">{back}
        <p className="text-center text-[11px] text-gray-500">{c.note}</p>
        {c.msgs.map(([who, x], i) => who ? (
          <div key={i} className="jb-bubble jb-bubble-them"><span className="block text-[10px] font-bold text-gray-500">{who}</span>{x}</div>
        ) : <p key={i} className="text-center text-[11px] italic text-gray-500">{x}</p>)}
      </div>
    );
  }
  const th = doc.sms[t];
  if (!th) return null;
  return (
    <div className="flex flex-col gap-1.5">{back}<p className="text-center text-xs font-semibold">{th.with}</p>
      {th.msgs.map(([me, x], i) => <div key={i} className={`jb-bubble ${me ? 'jb-bubble-me' : 'jb-bubble-them'}`}>{x}</div>)}
    </div>
  );
}

function Voicemail({ v }: { v: PhoneDoc['voicemail'] }) {
  const [playing, setPlaying] = useState(false);
  const [showText, setShowText] = useState(false);
  return (
    <div>
      <div className="rounded-xl bg-rose-50 p-3">
        <p className="font-semibold">{v.from}</p><p className="text-xs text-gray-500">{v.at} · 0:38</p>
        <div className="mt-3 flex items-center gap-3">
          <button type="button" className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-500 text-white" aria-label={playing ? 'Pause' : 'Écouter'}
            onClick={() => { if (playing) { stopSpeech(); setPlaying(false); } else { setShowText(true); setPlaying(speak(v.x, () => setPlaying(false))); } }}>
            {playing ? <Pause className="h-5 w-5" /> : <Play className="h-5 w-5" />}
          </button>
          <div className="flex h-8 flex-1 items-center gap-[3px]">{Array.from({ length: 28 }, (_, i) => <span key={i} className={`w-1 rounded bg-rose-400 ${playing ? 'animate-pulse' : ''}`} style={{ height: `${20 + ((i * 37) % 70)}%` }} />)}</div>
        </div>
      </div>
      <button type="button" className="mt-2 text-xs text-blue-600" onClick={() => setShowText((x) => !x)}>{showText ? 'Masquer la transcription' : 'Afficher la transcription'}</button>
      {showText && <p className="mt-2 whitespace-pre-line rounded-lg bg-gray-100 p-2 italic">« {v.x} »</p>}
    </div>
  );
}

function Gallery({ doc }: { doc: PhoneDoc }) {
  const h = useHunt();
  const [i, setI] = useState<number | null>(null);
  if (i === null) return (
    <div className="grid grid-cols-2 gap-2">{doc.gallery.map((g, j) => (
      <button key={j} type="button" onClick={() => setI(j)} className="relative overflow-hidden rounded-lg">
        <Art art={g.art} plate={g.art === 'van' && h.isDone('p_plaque') ? 'GS-737-RD' : g.plate} />
        {g.art === 'van' && !h.isDone('p_plaque') && <span className="jb-dot" />}
      </button>))}
    </div>
  );
  const g = doc.gallery[i];
  if (!g) return null;
  return (
    <div>
      <button type="button" onClick={() => setI(null)} className="mb-2 text-xs text-blue-600">← Galerie</button>
      <Art art={g.art} plate={g.art === 'van' && h.isDone('p_plaque') ? 'GS-737-RD' : g.plate} className="rounded-lg" />
      <p className="mt-1 text-xs text-gray-600">{g.caption}</p>
      {g.art === 'van' && <div className="mt-2 rounded-lg bg-gray-900 p-2 text-white"><Puzzle k="p_plaque" /></div>}
    </div>
  );
}
