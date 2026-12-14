import { NextResponse, NextRequest } from 'next/server';
import { clerkMiddleware, createRouteMatcher } from '@clerk/nextjs/server';

const isPublic = createRouteMatcher(['/', '/about', '/pricing', '/sign-in', '/sign-up', '/search', '/jobs', '/p/(.*)', '/legal(.*)', '/trust', '/transparency', '/partners', '/insights(.*)', '/for-firms', '/join', '/directory(.*)']);
const isOnboarding = createRouteMatcher(['/onboarding', '/profile/edit', '/feedback']);
const isDashboard = createRouteMatcher(['/dashboard']);
const isFirmArea = createRouteMatcher(['/team(.*)', '/firm(.*)']);
const isAuthCallback = createRouteMatcher(['/auth-callback']);
const isAdmin = createRouteMatcher(['/admin(.*)']);

export default clerkMiddleware(async (auth, req: NextRequest) => {
  const { userId, sessionId } = await auth();
  const hostname = req.nextUrl.hostname;
  const pathname = req.nextUrl.pathname;
  
  // Debug headers
  const response = NextResponse.next();
  response.headers.set('x-debug-host', hostname);
  response.headers.set('x-debug-path', pathname);
  response.headers.set('x-debug-cookie', req.cookies.get('onboarding_complete')?.value || 'missing');
  response.headers.set('x-debug-user-id', userId || 'none');
  response.headers.set('x-debug-session-id', sessionId || 'none');

  // Security headers
  response.headers.set('X-Robots-Tag', 'noarchive');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'interest-cohort=()');

  // Localhost bypass for development
  if (hostname === 'localhost' || hostname === '127.0.0.1') {
    response.headers.set('x-debug-bypass', 'localhost');
    return response;
  }

  // Block debug routes in production
  // SECURITY: also block test routes. Several had no auth and could send email
  // to arbitrary addresses, write to the DB, or list users' names and emails.
  // (/api/test-email is NOT blocked here: the admin send-emails page uses it,
  // and the route itself requires a verified admin.)
  const isTestRoute =
    pathname.startsWith('/api/test/') ||
    pathname === '/api/test-simple' ||
    pathname === '/api/test-connections';
  if ((pathname.startsWith('/api/debug/') || isTestRoute) && process.env.NODE_ENV === 'production') {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // API routes bypass - let them handle their own auth
  if (pathname.startsWith('/api/')) {
    response.headers.set('x-debug-bypass', 'api-route');
    return response;
  }

  // Public routes always allowed
  if (isPublic(req)) {
    response.headers.set('x-debug-redirect', 'none (public)');
    return response;
  }

  // No user - allow (will be handled by Clerk auth)
  if (!userId || !sessionId) {
    response.headers.set('x-debug-redirect', 'none (no user)');
    return response;
  }

  // Dashboard routes always allowed for signed-in users
  if (isDashboard(req)) {
    response.headers.set('x-debug-redirect', 'none (dashboard)');
    return response;
  }

  // Auth callback always allowed (handles post-login redirects)
  if (isAuthCallback(req)) {
    response.headers.set('x-debug-redirect', 'none (auth callback)');
    return response;
  }

  // Onboarding routes always allowed for signed-in users
  if (isOnboarding(req)) {
    response.headers.set('x-debug-redirect', 'none (onboarding)');
    return response;
  }

  // Admin routes always allowed for signed-in users (bypass onboarding check)
  if (isAdmin(req)) {
    response.headers.set('x-debug-redirect', 'none (admin)');
    return response;
  }

  // Firm area routes always allowed for signed-in users (bypass onboarding check)
  // Firm admins have their own onboarding flow
  if (isFirmArea(req)) {
    response.headers.set('x-debug-redirect', 'none (firm area)');
    return response;
  }

  // Do not enforce onboarding via cookie at middleware level.
  // Cookie state can drift across devices/browsers and causes
  // verified users to get incorrectly forced into profile edit.
  response.headers.set('x-debug-onboarding-check', 'skipped');
  response.headers.set('x-debug-redirect', 'none (onboarding check skipped)');
  return response;
});

export const config = {
  matcher: ['/((?!_next|.*\\..*).*)'],
};

