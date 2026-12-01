import { lazy, Suspense, useEffect } from 'react';
import { audio } from './audio/AudioEngine';
import { poseEngine } from './pose/PoseEngine';
import { useApp } from './state/store';
import { CareerScreen, ExhibitionScreen, MainMenu, TitleScreen, VersusScreen } from './ui/Menus';
import MenuBackdrop from './ui/MenuBackdrop';
import LoadingOverlay from './ui/LoadingOverlay';

const FightScreen = lazy(() => import('./ui/FightScreen'));
const Calibration = lazy(() => import('./ui/Calibration'));
const Results = lazy(() => import('./ui/Results'));
const SettingsScreen = lazy(() => import('./ui/SettingsScreen'));
const PoseLab = lazy(() => import('./ui/PoseLab'));
const GymScreen = lazy(() => import('./ui/GymScreen'));
const DrillScreen = lazy(() => import('./ui/DrillScreen'));
const ModelLab = lazy(() => import('./ui/ModelLab'));

// dev shortcuts: ?quick=fight | versus | sparring | drill:<id> | poselab (keyboard, no camera)
const quick = new URLSearchParams(location.search).get('quick');
if (quick) {
  const st = useApp.getState();
  if (quick === 'fight' || quick === 'versus' || quick === 'sparring')
    st.startMatch({
      mode: quick === 'fight' ? 'exhibition' : quick,
      p1: 'p-kid',
      p2: quick === 'versus' ? 'p-blue' : quick === 'sparring' ? 'rosa' : (new URLSearchParams(location.search).get('opp') ?? 'rosa'),
      tier: Number(new URLSearchParams(location.search).get('tier') ?? 2) as 1 | 2 | 3 | 4,
      rounds: 3,
      roundSeconds: 60,
      inputs: ['keyboard', quick === 'versus' ? 'keyboard' : 'ai'],
    });
  else if (quick.startsWith('drill:')) {
    st.setSettings({ p1Input: 'keyboard' });
    st.startDrill(quick.slice(6) as never);
  } else st.go(quick as never);
}

const MENU_SCREENS = new Set(['title', 'menu', 'career', 'exhibition', 'versus', 'settings', 'gym']);

export default function App() {
  const screen = useApp((s) => s.screen);
  const settings = useApp((s) => s.settings);
  const look = useApp((s) => s.profile.look);
  useEffect(() => {
    audio.setVolumes({ master: settings.masterVol, sfx: settings.sfxVol, crowd: settings.crowdVol, voice: settings.voiceVol });
    audio.coachVoice = settings.coachVoice;
    poseEngine.configure({ sensitivity: settings.sensitivity });
  }, [settings]);
  // stop the webcam whenever we are back in the menus
  useEffect(() => {
    if (MENU_SCREENS.has(screen) && screen !== 'gym' && poseEngine.mode !== 'none') poseEngine.stop();
  }, [screen]);
  if (new URLSearchParams(location.search).get('lab') === 'model')
    return (
      <Suspense fallback={null}>
        <ModelLab />
      </Suspense>
    );
  const menu = MENU_SCREENS.has(screen);
  return (
    <div className="relative h-full w-full overflow-hidden">
      {menu && <MenuBackdrop a={look} b={screen === 'gym' ? 'rosa' : 'viktor'} />}
      <Suspense fallback={<LoadingOverlay progress={0.3} label="Loading" />}>
        {screen === 'title' && <TitleScreen />}
        {screen === 'menu' && <MainMenu />}
        {screen === 'career' && <CareerScreen />}
        {screen === 'exhibition' && <ExhibitionScreen />}
        {screen === 'versus' && <VersusScreen />}
        {screen === 'settings' && <SettingsScreen />}
        {screen === 'gym' && <GymScreen />}
        {screen === 'poselab' && <PoseLab />}
        {screen === 'calibrate' && <Calibration />}
        {screen === 'fight' && <FightScreen />}
        {screen === 'drill' && <DrillScreen />}
        {screen === 'results' && <Results />}
      </Suspense>
    </div>
  );
}
