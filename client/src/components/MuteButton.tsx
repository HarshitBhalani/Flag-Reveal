import { useEffect, useState } from 'react';
import { isMuted, onMuteChange, setMuted } from '../sfx';
import { Icon } from './Icon';

export function MuteButton({ floating }: { floating?: boolean }) {
  const [m, setM] = useState(isMuted);
  useEffect(() => {
    const off = onMuteChange(setM);
    return () => {
      off();
    };
  }, []);
  return (
    <button className={`icon-btn ${floating ? 'mute' : ''}`}aria-label={m ? 'Unmute sounds' : 'Mute sounds'} title={m ? 'Unmute' : 'Mute'} onClick={() => setMuted(!m)}>
      <Icon name={m ? 'soundOff' : 'soundOn'} size={20} />
    </button>
  );
}
