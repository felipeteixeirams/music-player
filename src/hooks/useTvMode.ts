import { useCallback, useEffect, useState } from 'react';
import {
  TV_MODE_EVENT,
  evaluateTvMode,
  isLandscapePlayerViewport,
  isWidescreenViewport,
  readTvModePreference,
  saveTvModePreference,
  type TvModePreference
} from '../utils/tvMode';

export interface TvViewportState {
  tvPerf: boolean;
  preference: TvModePreference;
  setPreference: (pref: TvModePreference) => void;
  isWidescreen: boolean;
  isLandscapePlayer: boolean;
}

export function useTvMode(): TvViewportState {
  const [preference, setPrefState] = useState<TvModePreference>(readTvModePreference);
  const [tvPerf, setTvPerf] = useState<boolean>(() => evaluateTvMode(readTvModePreference()));
  const [isWidescreen, setIsWidescreen] = useState<boolean>(isWidescreenViewport);
  const [isLandscapePlayer, setIsLandscapePlayer] = useState<boolean>(isLandscapePlayerViewport);

  useEffect(() => {
    const sync = () => {
      const pref = readTvModePreference();
      setPrefState(pref);
      setTvPerf(evaluateTvMode(pref));
      setIsWidescreen(isWidescreenViewport());
      setIsLandscapePlayer(isLandscapePlayerViewport());
    };

    window.addEventListener('resize', sync, { passive: true });
    window.addEventListener('orientationchange', sync);
    window.addEventListener(TV_MODE_EVENT, sync);
    return () => {
      window.removeEventListener('resize', sync);
      window.removeEventListener('orientationchange', sync);
      window.removeEventListener(TV_MODE_EVENT, sync);
    };
  }, []);

  const setPreference = useCallback((pref: TvModePreference) => {
    saveTvModePreference(pref);
    setPrefState(pref);
    setTvPerf(evaluateTvMode(pref));
  }, []);

  return { tvPerf, preference, setPreference, isWidescreen, isLandscapePlayer };
}
