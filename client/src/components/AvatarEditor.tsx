import { AVATAR_PARTS, avatarCode, parseAvatar, randomAvatar, type AvatarPart } from '@flag/shared';
import { Avatar } from './Avatar';
import { Icon } from './Icon';

const LABEL: Record<AvatarPart, string> = { color: 'Color', eyes: 'Eyes', mouth: 'Mouth', hat: 'Hat' };
// top-to-bottom, so each arrow sits next to the part it changes
const ROWS: AvatarPart[] = ['hat', 'eyes', 'mouth', 'color'];

export function AvatarEditor({ value, onChange, country }: { value: string; onChange: (code: string) => void; country?: string | null }) {
  const cfg = parseAvatar(value) ?? parseAvatar(randomAvatar())!;

  const step = (part: AvatarPart, dir: 1 | -1) => {
    const n = AVATAR_PARTS[part];
    onChange(avatarCode({ ...cfg, [part]: (cfg[part] + dir + n) % n }));
  };

  return (
    <div className="avatar-editor">
      <div className="avatar-stage">
        <div className="arrows left">
          {ROWS.map((p) => (
            <button key={p} className="arrow" aria-label={`Previous ${LABEL[p]}`} title={`${LABEL[p]}`} onClick={() => step(p, -1)}>
              <Icon name="left" size={18} />
            </button>
          ))}
        </div>
        <div className="avatar-big">
          <Avatar config={cfg} size={128} title="Your avatar" country={country} />
        </div>
        <div className="arrows right">
          {ROWS.map((p) => (
            <button key={p} className="arrow" aria-label={`Next ${LABEL[p]}`} title={`${LABEL[p]}`} onClick={() => step(p, 1)}>
              <Icon name="right" size={18} />
            </button>
          ))}
        </div>
      </div>
      <button className="btn small ghost-ink randomize" onClick={() => onChange(randomAvatar())}>
        <Icon name="dice" size={18} /> Randomize
      </button>
    </div>
  );
}
