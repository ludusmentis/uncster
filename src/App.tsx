import { useCallback, useEffect, useState } from 'react';
import Home from './pages/Home';
import Callback from './pages/Callback';
import PlaylistTracks from './pages/PlaylistTracks';
import GameSetup from './pages/GameSetup';
import Game from './pages/Game';
import Header from './components/Header';
import PageShell from './components/PageShell';
import { navigate, parseRoute, subscribeRoute } from './routing';
import { beginLogin } from './auth/spotifyAuth';
import { loadTokens, hasUsableAccessToken } from './auth/tokenStore';
import {
  emitAuthConnected,
  emitAuthDisconnected,
  getAuthState,
  subscribeAuth,
} from './auth/AuthContext';
import { PremiumGate, AccountErrorWatcher } from './components/PremiumGate';
import { fetchCurrentUser } from './api/user';
import { logout } from './api/auth';
import { PlayerProvider } from './playback/PlayerProvider';
import { disconnectPlayer } from './playback/useSpotifyPlayer';

/**
 * App shell (M003 / S03-2, T2): every route shares the same chrome —
 * pulsing Monoton 'Uncster' header (identity / connect / logout) plus the
 * PageShell container. App owns the auth-chrome state lifted out of Home
 * (03-2-T2) so subscribeAuth / emitAuth wiring stays intact and identity
 * renders identically on Home, Playlist Tracks and Callback.
 */
export default function App(): JSX.Element {
  const [path, setPath] = useState(window.location.pathname);
  const [authed, setAuthed] = useState(hasUsableAccessToken(loadTokens()));
  const [everConnected, setEverConnected] = useState(getAuthState().status === 'connected');
  const [authError, setAuthError] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileRetryCount, setProfileRetryCount] = useState(0);
  // Premium gate (D014, amended for Spotify's 2026 Web API change): the
  // profile no longer carries `product`, so it cannot gate — blocked only
  // once the SDK account_error backstop fires.
  const [premiumBlocked, setPremiumBlocked] = useState(false);
  const [accountError, setAccountError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeRoute((next) => setPath(next));
    return unsubscribe;
  }, []);

  useEffect(() => {
    // Track auth state pushed from non-React code (e.g. authedFetch's
    // failed-refresh wipe) so the chrome flips to Reconnect automatically.
    const unsubscribe = subscribeAuth((state) => {
      setAuthed(state.status === 'connected');
      if (state.status === 'connected') {
        setEverConnected(true);
      }
      if (state.status === 'disconnected' && state.reason) {
        setAuthError(state.reason);
      }
    });
    if (hasUsableAccessToken(loadTokens())) {
      emitAuthConnected();
    } else {
      emitAuthDisconnected();
    }
    return unsubscribe;
  }, []);

  // Load the signed-in user's display name (GET /v1/me) for the header.
  // A profile failure is non-fatal: the header falls back to the generic
  // signed-in label with a retryable inline error surfaced on Home.
  // Premium gate (D014, amended): GET /v1/me no longer returns `product`,
  // so the profile only supplies the display name — an authed user always
  // proceeds to SDK initialization. Premium detection is the SDK
  // account_error backstop (AccountErrorWatcher below).
  useEffect(() => {
    if (!authed) {
      setDisplayName(null);
      setProfileError(null);
      setPremiumBlocked(false);
      setAccountError(null);
      return;
    }
    let cancelled = false;
    setProfileError(null);
    fetchCurrentUser()
      .then((user) => {
        if (cancelled) return;
        setDisplayName(user.display_name ?? user.id);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error('[profile] failed to load display name', err);
        setProfileError(
          err instanceof Error
            ? err.message
            : 'Failed to load your profile.',
        );
      });
    return () => {
      cancelled = true;
    };
  }, [authed, profileRetryCount]);

  const handleConnect = (): void => {
    beginLogin().catch((err: unknown) => setAuthError(String(err)));
  };

  // Log out: wipe all session state (tokens, PKCE keys, refresh flight) so
  // the next visit starts a fresh login. The subscribeAuth listener flips
  // the chrome back to the Connect entry point, and navigate('/') returns
  // the route to the Home connect view so a data route (e.g. /playlist/:id)
  // doesn't keep fetching unauthed after tokens are gone.
  const handleLogout = (): void => {
    // S01-T3 ordering contract: kill the SDK Connect device BEFORE wiping
    // tokens, so a lingering SDK token callback cannot resurrect a ghost
    // session (it sees no tokens and emits disconnected instead).
    disconnectPlayer();
    logout();
    setAuthed(false);
    setEverConnected(false);
    setDisplayName(null);
    setPremiumBlocked(false);
    setAccountError(null);
    // Route back to Home (connect view) — last, after the D012/D016 teardown
    // ordering above, so the data route doesn't render unauthed.
    navigate('/');
  };

  // Premium gate (D014, amended): fully blocking — replaces routes and
  // chrome with the PremiumGate screen. The SDK account_error backstop
  // (AccountErrorWatcher inside PlayerProvider below) is the sole trigger,
  // covering both first-time non-premium logins and mid-session downgrades.
  const handleAccountError = useCallback((message: string): void => {
    setAccountError(message);
    setPremiumBlocked(true);
  }, []);

  if (premiumBlocked) {
    console.error('[premium-gate] blocking app:', accountError ?? 'account_error');
    return <PremiumGate onLogout={handleLogout} />;
  }

  const route = parseRoute(path);

  let content: JSX.Element;
  switch (route.name) {
    case 'callback':
      content = <Callback />;
      break;
    case 'playlist':
      content = <PlaylistTracks id={route.id} />;
      break;
    case 'setup':
      content = <GameSetup id={route.id} />;
      break;
    case 'game':
      content = <Game />;
      break;
    default:
      content = (
        <Home
          authed={authed}
          everConnected={everConnected}
          authError={authError}
          profileError={profileError}
          onRetryProfile={() => setProfileRetryCount((n) => n + 1)}
          onConnect={handleConnect}
        />
      );
  }

  return (
    <>
      <Header
        authed={authed}
        displayName={displayName}
        everConnected={everConnected}
        onConnect={handleConnect}
        onLogout={handleLogout}
      />
      <PageShell>
        {/* App-level player singleton keyed on authed (D012): the Connect
            device persists across routes and disconnects on logout. */}
        <PlayerProvider authed={authed}>
          {/* Premium gate backstop (D014): routes SDK account_error to the
              blocking screen. No-op while unauthed (player disabled). */}
          <AccountErrorWatcher onAccountError={handleAccountError} />
          {content}
        </PlayerProvider>
      </PageShell>
    </>
  );
}
