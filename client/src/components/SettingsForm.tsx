import { DIFFICULTIES, REGIONS, type Difficulty, type GameSettings, type Pool, type Region } from '@flag/shared';

const DIFFICULTY_LABEL: Record<Difficulty, string> = {
  easy: 'Easy (popular flags)',
  medium: 'Medium',
  hard: 'Hard (rare flags)',
  mixed: 'All levels',
};

const POOL_LABEL: Record<Pool, string> = {
  countries: 'Countries (197)',
  all: 'All incl. territories (250)',
};
const RADIUS_LABEL: Record<number, string> = { 20: 'Small', 30: 'Medium', 45: 'Large' };

export function SettingsForm({
  value,
  onChange,
  disabled,
}: {
  value: GameSettings;
  onChange: (patch: Partial<GameSettings>) => void;
  disabled?: boolean;
}) {
  return (
    <div className="grid">
      <Select label="Rounds" value={value.rounds} options={[3, 5, 10, 15, 20]} disabled={disabled} onChange={(v) => onChange({ rounds: v })} />
      <Select
        label="Time / round"
        value={value.roundTime}
        options={[30, 45, 60, 90, 120]}
        format={(v) => `${v}s`}
        disabled={disabled}
        onChange={(v) => onChange({ roundTime: v })}
      />
      <Select label="Clicks" value={value.maxClicks} options={[4, 6, 8, 12, 20]} disabled={disabled} onChange={(v) => onChange({ maxClicks: v })} />
      <Select
        label="Spotlight size"
        value={value.radius}
        options={[20, 30, 45]}
        format={(v) => RADIUS_LABEL[v] ?? `${v}px`}
        disabled={disabled}
        onChange={(v) => onChange({ radius: v })}
      />
      <Select<Pool>
        label="Flags"
        value={value.pool}
        options={['countries', 'all']}
        format={(v) => POOL_LABEL[v]}
        disabled={disabled}
        onChange={(v) => onChange({ pool: v })}
      />
      <Select<Difficulty>
        label="Difficulty"
        value={value.difficulty}
        options={[...DIFFICULTIES]}
        format={(v) => DIFFICULTY_LABEL[v]}
        disabled={disabled}
        onChange={(v) => onChange({ difficulty: v })}
      />
      <Select<Region>
        label="Region"
        value={value.region}
        options={[...REGIONS]}
        format={(v) => (v === 'all' ? 'Whole world' : v)}
        disabled={disabled}
        onChange={(v) => onChange({ region: v })}
      />
    </div>
  );
}

function Select<T extends string | number>(props: {
  label: string;
  value: T;
  options: T[];
  format?: (v: T) => string;
  disabled?: boolean;
  onChange: (v: T) => void;
}) {
  // keep a non-standard value (e.g. set by an older client) visible
  const options = props.options.includes(props.value) ? props.options : [props.value, ...props.options];
  return (
    <label className="field small">
      <span>{props.label}</span>
      <select
        value={String(props.value)}
        disabled={props.disabled}
        onChange={(e) => {
          const v = options.find((o) => String(o) === e.target.value);
          if (v !== undefined) props.onChange(v);
        }}
      >
        {options.map((o) => (
          <option key={String(o)} value={String(o)}>
            {props.format ? props.format(o) : String(o)}
          </option>
        ))}
      </select>
    </label>
  );
}
