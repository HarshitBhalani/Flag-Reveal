import { useRef, useState } from 'react';
import {
  DEFAULT_SETTINGS,
  NAME_MAX,
  ROOM_CODE_RE,
  parseAvatar,
  randomAvatar,
  type Ack,
  type Profile,
  type GameSettings,
} from '@flag/shared';
import { socket, storage } from '../socket';
import { SettingsForm } from '../components/SettingsForm';
import { AvatarEditor } from '../components/AvatarEditor';
import { Logo } from '../components/Logo';
import { Icon } from '../components/Icon';
import { DailyCard } from '../components/DailyCard';
import { CountryPicker } from '../components/CountryPicker';
import { isFlagCode } from '../components/Avatar';
import { useCountries } from '../countries';

const NAME_KEY = 'flag.name';
const AVATAR_KEY = 'flag.avatar2';
const COUNTRY_KEY = 'flag.country';

export function codeFromUrl(): string {
  const c = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? '';
  return ROOM_CODE_RE.test(c) ? c : '';
}

export function Home({ connected, onError }: { connected: boolean; onError: (m: string) => void }) {
  const [name, setName] = useState(() => storage.get(NAME_KEY) ?? '');
  const [avatar, setAvatarState] = useState(() => {
    const a = storage.get(AVATAR_KEY);
    if (a && parseAvatar(a)) return a;
    // remember the first random one too, otherwise the player looks different on every visit
    const fresh = randomAvatar();
    storage.set(AVATAR_KEY, fresh);
    return fresh;
  });
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [code, setCode] = useState(codeFromUrl);
  const [isPublic, setIsPublic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [invited] = useState(() => !!codeFromUrl()); // read once: App clears the URL param
  // null = never asked; '' = player skipped / removed it
  const [country, setCountryState] = useState<string | null>(() => storage.get(COUNTRY_KEY));
  const [pickerOpen, setPickerOpen] = useState(() => storage.get(COUNTRY_KEY) === null); // ask on first visit
  const { list: countries } = useCountries();
  const countryName = country ? countries?.find((c) => c.code === country)?.name : null;

  const setAvatar = (a: string) => {
    setAvatarState(a);
    storage.set(AVATAR_KEY, a);
  };
  const setCountry = (c: string) => {
    setCountryState(c);
    storage.set(COUNTRY_KEY, c);
  };
  const closePicker = () => {
    if (country === null) setCountry(''); // "skip" counts as answered, don't nag again
    setPickerOpen(false);
  };

  const trimmed = name.trim();
  const valid = trimmed.length >= 2;
  const codeOk = ROOM_CODE_RE.test(code);
  const ready = connected && !busy;
  const [nudge, setNudge] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  function go(send: (profile: Profile, done: (a: Ack<{ code: string }>) => void) => void) {
    if (!ready) return;
    if (!valid) {
      // buttons stay lively; point the player at what's missing instead of greying everything out
      setNudge(true);
      nameRef.current?.focus();
      setTimeout(() => setNudge(false), 400);
      return;
    }
    storage.set(NAME_KEY, trimmed);
    setBusy(true);
    send({ name: trimmed, avatar, country: country ?? '' }, (res) => {
      setBusy(false);
      if (!res.ok) onError(res.error ?? 'Something went wrong');
    });
  }

  const solo = () => go((p, done) => socket.emit('solo:start', { ...p, settings }, done));
  const daily = () => go((p, done) => socket.emit('daily:start', p, done));
  const quick = () => go((p, done) => socket.emit('room:quick', p, done));
  const create = () => go((p, done) => socket.emit('room:create', { ...p, isPublic, settings }, done));
  const join = () => codeOk && go((p, done) => socket.emit('room:join', { ...p, code }, done));

  return (
    <main className="home">
      <Logo />

      <section className="panel home-panel">
        <div className="home-grid">
          <AvatarEditor value={avatar} onChange={setAvatar} country={country} />

          <div className="home-actions">
            <div className="name-row">
              <label className={`field ${nudge ? 'shake' : ''}`}>
                <span className="label">Nickname</span>
                <input
                  ref={nameRef}
                  className="input big"
                  value={name}
                  maxLength={NAME_MAX}
                  placeholder="Enter your name"
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (invited ? join() : quick())}
                  autoComplete="nickname"
                />
              </label>
              <div className="field">
                <span className="label">Country</span>
                <button
                  className="country-btn"
                  onClick={() => setPickerOpen(true)}
                  title={countryName ?? 'Pick your country'}
                  aria-label={countryName ? `Country: ${countryName}. Change` : 'Pick your country'}
                >
                  {isFlagCode(country) ? <img src={`/flags/${country}.svg`} alt="" /> : <Icon name="globe" size={24} />}
                  <span className="country-btn-name">{countryName ?? 'Pick'}</span>
                </button>
              </div>
            </div>

            {invited ? (
              <button className="btn go huge" disabled={!ready} onClick={join}>
                <Icon name="door" size={26} /> Join room {code}
              </button>
            ) : (
              <button className="btn go huge" disabled={!ready} onClick={quick}>
                <Icon name="play" size={26} /> Play!
              </button>
            )}

            <div className="btn-row">
              <button className="btn blue" disabled={!ready} onClick={create}>
                <Icon name="plus" size={20} /> Create room
              </button>
              <button className="btn sun" disabled={!ready} onClick={solo}>
                <Icon name="user" size={20} /> Solo
              </button>
            </div>

            <div className="join-row">
              <input
                className="input code"
                value={code}
                maxLength={6}
                placeholder="ROOM CODE"
                aria-label="Room code"
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                onKeyDown={(e) => e.key === 'Enter' && join()}
              />
              <button className="btn" disabled={!ready || !codeOk} onClick={join}>
                Join
              </button>
            </div>
            {!valid && (name.length > 0 || nudge) && <div className="hint-line warn">Pick a name first (2+ characters)</div>}
          </div>
        </div>

        <details className="settings">
          <summary>
            <Icon name="gear" size={18} /> Settings for your room / solo game
          </summary>
          <SettingsForm value={settings} onChange={(p) => setSettings((s) => ({ ...s, ...p }))} />
          <label className="check">
            <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
            Public room: strangers pressing <b>Play!</b> can join
          </label>
        </details>
      </section>

      <DailyCard connected={connected} busy={busy} onPlay={daily} />

      <section className="how">
        <div className="how-step">
          <span className="how-icon">
            <Icon name="target" size={28} />
          </span>
          <b>Peek</b>
          <span>Click the dark flag to uncover a small circle. Clicks are limited.</span>
        </div>
        <div className="how-step">
          <span className="how-icon">
            <Icon name="globe" size={28} />
          </span>
          <b>Guess</b>
          <span>The tiles tell you how many letters the country has.</span>
        </div>
        <div className="how-step">
          <span className="how-icon">
            <Icon name="bolt" size={28} />
          </span>
          <b>Be first</b>
          <span>Faster guesses with fewer peeks score more points.</span>
        </div>
      </section>
      {pickerOpen && (
        <CountryPicker
          value={country ?? ''}
          avatar={avatar}
          firstTime={country === null}
          onPick={(c) => {
            setCountry(c);
            setPickerOpen(false);
          }}
          onClose={closePicker}
        />
      )}
    </main>
  );
}
