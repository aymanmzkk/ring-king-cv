import { useEffect, useState } from 'react';
import { audio } from '../audio/AudioEngine';
import { poseEngine } from '../pose/PoseEngine';
import { defaultSettings, useApp, type InputKind, type StanceMode } from '../state/store';
import { Btn, MenuShell, Segmented } from './Menus';

function Slider({ label, value, min, max, step, onChange, fmt }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; fmt?: (v: number) => string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="flex justify-between font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/50">
        {label} <b className="text-white">{fmt ? fmt(value) : value}</b>
      </span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="accent-[#f6c544]" />
    </label>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Segmented
      label={label}
      value={value ? 'on' : 'off'}
      onChange={(v) => onChange(v === 'on')}
      options={[
        { v: 'on', label: 'On' },
        { v: 'off', label: 'Off' },
      ]}
    />
  );
}

export default function SettingsScreen() {
  const s = useApp((st) => st.settings);
  const set = useApp((st) => st.setSettings);
  const setProfile = useApp((st) => st.setProfile);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    poseEngine.listCameras().then(setCams);
  }, []);
  useEffect(() => {
    audio.setVolumes({ master: s.masterVol, sfx: s.sfxVol, crowd: s.crowdVol, voice: s.voiceVol });
    audio.coachVoice = s.coachVoice;
    poseEngine.configure({ sensitivity: s.sensitivity });
    poseEngine.configure({ stanceMode: s.stance[0] }, 0);
    poseEngine.configure({ stanceMode: s.stance[1] }, 1);
  }, [s]);
  const stanceOpts: { v: StanceMode; label: string }[] = [
    { v: 'auto', label: 'Auto-detect' },
    { v: 'orthodox', label: 'Orthodox' },
    { v: 'southpaw', label: 'Southpaw' },
  ];
  const inputOpts: { v: InputKind; label: string }[] = [
    { v: 'webcam', label: 'Webcam' },
    { v: 'keyboard', label: 'Keyboard' },
    { v: 'gamepad', label: 'Gamepad' },
  ];
  return (
    <MenuShell title="SETTINGS" kicker="Camera · controls · audio · graphics">
      <div className="grid gap-6 md:grid-cols-2">
        <section className="flex flex-col gap-4 rounded-xl bg-panel/80 p-5 ring-1 ring-white/10">
          <h2 className="font-display text-3xl text-white">Camera & tracking</h2>
          <label className="flex flex-col gap-1.5">
            <span className="font-cond text-xs font-bold uppercase tracking-[0.3em] text-white/50">Webcam</span>
            <select value={s.cameraId} onChange={(e) => set({ cameraId: e.target.value })} className="rounded-md bg-black/50 px-3 py-2 text-white ring-1 ring-white/15">
              <option value="">Default camera</option>
              {cams.map((c, i) => (
                <option key={c.deviceId || i} value={c.deviceId}>
                  {c.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          </label>
          <Segmented
            label="Pose model"
            value={s.model}
            onChange={(v) => set({ model: v })}
            options={[
              { v: 'full', label: 'Full (accurate)' },
              { v: 'lite', label: 'Lite (fast laptops)' },
            ]}
          />
          <Slider label="Move sensitivity" value={s.sensitivity} min={0.6} max={1.6} step={0.05} onChange={(v) => set({ sensitivity: v })} fmt={(v) => `${v.toFixed(2)}×`} />
          <Segmented label="Player 1 stance" value={s.stance[0]} onChange={(v) => set({ stance: [v, s.stance[1]] })} options={stanceOpts} />
          <Segmented label="Player 2 stance" value={s.stance[1]} onChange={(v) => set({ stance: [s.stance[0], v] })} options={stanceOpts} />
          <Toggle label="Mirror my body on the avatar (motion capture)" value={s.mirrorAvatar} onChange={(v) => set({ mirrorAvatar: v })} />
          <Toggle label="Picture-in-picture skeleton feed" value={s.showPiP} onChange={(v) => set({ showPiP: v })} />
        </section>
        <section className="flex flex-col gap-4 rounded-xl bg-panel/80 p-5 ring-1 ring-white/10">
          <h2 className="font-display text-3xl text-white">Controls & presentation</h2>
          <Segmented label="Player 1 input" value={s.p1Input} onChange={(v) => set({ p1Input: v })} options={inputOpts} />
          <Segmented label="Player 2 input (duel)" value={s.p2Input} onChange={(v) => set({ p2Input: v })} options={inputOpts} />
          <Segmented
            label="1P camera"
            value={s.cameraStyle}
            onChange={(v) => set({ cameraStyle: v })}
            options={[
              { v: 'behind', label: 'Behind the fighter' },
              { v: 'broadcast', label: 'Ringside TV' },
            ]}
          />
          <Segmented
            label="Graphics"
            value={s.quality}
            onChange={(v) => set({ quality: v })}
            options={[
              { v: 'high', label: 'High' },
              { v: 'medium', label: 'Medium' },
            ]}
          />
          <Slider label="Master volume" value={s.masterVol} min={0} max={1} step={0.05} onChange={(v) => set({ masterVol: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
          <Slider label="Effects" value={s.sfxVol} min={0} max={1} step={0.05} onChange={(v) => set({ sfxVol: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
          <Slider label="Crowd" value={s.crowdVol} min={0} max={1} step={0.05} onChange={(v) => set({ crowdVol: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
          <Slider label="Announcer & coach" value={s.voiceVol} min={0} max={1} step={0.05} onChange={(v) => set({ voiceVol: v })} fmt={(v) => `${Math.round(v * 100)}%`} />
          <Toggle label="Corner coaching voice" value={s.coachVoice} onChange={(v) => set({ coachVoice: v })} />
        </section>
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <Btn onClick={() => set(defaultSettings)}>Reset settings</Btn>
        <Btn
          onClick={() => {
            if (confirm('Reset career, medals and high scores?'))
              setProfile({ careerBeaten: [], record: { w: 0, l: 0, d: 0, ko: 0 }, staminaBonus: 0, highScores: {}, medals: {} });
          }}
        >
          Reset progress
        </Btn>
      </div>
      <div className="mt-6 max-w-3xl rounded-xl bg-white/5 p-4 text-sm leading-relaxed text-white/65">
        <b className="text-white">Keyboard:</b> P1 — Q jab · W cross · E lead hook · R rear hook · A lead uppercut · S rear uppercut · D or ↑ block · Z/C or ←/→ slip · X or ↓ duck (duck + slip =
        weave) · V clinch · F switch stance. P2 — U I O P · J K · L block · M / . slip · , duck · / clinch.
        <br />
        <b className="text-white">Gamepad:</b> X jab · Y cross · B lead hook · RB rear hook · A rear uppercut · RT lead uppercut · LB/LT block · left stick slip/duck · stick click clinch.
      </div>
    </MenuShell>
  );
}
