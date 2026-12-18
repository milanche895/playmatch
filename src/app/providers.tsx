'use client';

import { Component, ReactNode, Suspense, useEffect, useState } from 'react';
import {
  ThemeProvider as MuiThemeProvider,
  CssBaseline,
  useMediaQuery,
  Container,
  CircularProgress,
  Box,
  Typography,
  Button,
} from '@mui/material';
import { AppRouterCacheProvider } from '@mui/material-nextjs/v16-appRouter';
import { ThemeProvider as CustomThemeProvider, useThemeMode } from '../context/ThemeContext';
import createAppTheme from '../theme';
import Navbar from '../components/Navbar';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { User } from '../types';
import { clearPlayerLocationSession, syncPlayerLocation } from '../lib/location';
import PostRegisterNotificationDialog from '../components/PostRegisterNotificationDialog';
import OnboardingTour from '../components/OnboardingTour';
import { initPushNotifications } from '../lib/notifications';
import { BOTTOM_NAV_HEIGHT, BOTTOM_NAV_VISIBLE_PATHS, COURT_BOTTOM_NAV_PATHS } from '../components/BottomNav';
import { NavigationHistory, useLocation } from '../lib/router';
import api from '../lib/api';
import { registerCustomGames } from '../constants/games';

class ErrorBoundary extends Component<{ children: ReactNode }, { hasError: boolean }> {
  constructor(props: { children: ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  render() {
    if (this.state.hasError) {
      return (
        <Box display="flex" flexDirection="column" alignItems="center" justifyContent="center" minHeight="50vh" gap={2}>
          <Typography variant="h6">Nešto je pošlo naopako.</Typography>
          <Button variant="contained" onClick={() => { this.setState({ hasError: false }); window.location.href = '/'; }}>
            Vrati se na početnu
          </Button>
        </Box>
      );
    }
    return this.props.children;
  }
}

function AppShell({ children }: { children: React.ReactNode }) {
  const { user, loading, loadSession } = useAuth();
  const [catalogReady, setCatalogReady] = useState(false);
  const { mode } = useThemeMode();
  const theme = createAppTheme(mode);
  const { pathname } = useLocation();
  const isMobile = useMediaQuery('(max-width:899.95px)');
  const hasBottomNav =
    isMobile &&
    ((user?.role === 'player' && BOTTOM_NAV_VISIBLE_PATHS.includes(pathname)) ||
      (user?.role === 'court' && COURT_BOTTOM_NAV_PATHS.includes(pathname)));

  useEffect(() => {
    const controller = new AbortController();
    loadSession(controller.signal);
    return () => controller.abort();
  }, [loadSession]);

  // Admin-approved custom games must be in the catalog before any screen renders.
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => setCatalogReady(true), 3000);
    api.get('/api/games/custom', { signal: controller.signal })
      .then((res) => { if (Array.isArray(res.data)) registerCustomGames(res.data); })
      .catch(() => {})
      .finally(() => { window.clearTimeout(timer); if (!controller.signal.aborted) setCatalogReady(true); });
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, []);

  useEffect(() => {
    if (user?.role === 'player') {
      syncPlayerLocation();
    } else if (user?.role === 'court') {
      clearPlayerLocationSession();
    }
  }, [user?._id, user?.role]);

  useEffect(() => {
    initPushNotifications().catch((err) => {
      console.warn('Failed to initialize push notifications:', err);
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch((err) => {
        console.warn('SW registration failed:', err);
      });
    }
  }, []);

  return (
    <MuiThemeProvider theme={theme}>
      <CssBaseline />
      <NavigationHistory />
      <Box
        sx={{
          minHeight: '100vh',
          bgcolor: 'background.default',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Navbar />
        <OnboardingTour />
        <PostRegisterNotificationDialog />
        <Box
          component="main"
          sx={{
            flex: 1,
            py: { xs: 2, sm: 3 },
            px: { xs: 1.5, sm: 2, md: 3 },
            // "&&" keeps the bottom-nav clearance above the responsive py/px shorthand rules
            ...(hasBottomNav && {
              '&&': { pb: `calc(${BOTTOM_NAV_HEIGHT + 16}px + env(safe-area-inset-bottom))` },
            }),
            bgcolor: 'background.default',
          }}
        >
          <Container
            maxWidth={false}
            sx={{
              px: { xs: 0, sm: 1 },
            }}
          >
            {loading || !catalogReady ? (
              <Box display="flex" justifyContent="center" alignItems="center" minHeight="50vh">
                <CircularProgress />
              </Box>
            ) : (
              children
            )}
          </Container>
        </Box>
      </Box>
    </MuiThemeProvider>
  );
}

export default function Providers({
  children,
  initialUser,
}: {
  children: React.ReactNode;
  initialUser: User | null;
}) {
  return (
    <AppRouterCacheProvider>
      <ErrorBoundary>
        <CustomThemeProvider>
          <AuthProvider initialUser={initialUser}>
            <Suspense
              fallback={
                <Box display="flex" justifyContent="center" alignItems="center" minHeight="100vh">
                  <CircularProgress />
                </Box>
              }
            >
              <AppShell>{children}</AppShell>
            </Suspense>
          </AuthProvider>
        </CustomThemeProvider>
      </ErrorBoundary>
    </AppRouterCacheProvider>
  );
}
