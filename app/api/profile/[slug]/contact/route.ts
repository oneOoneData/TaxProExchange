import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { auth } from '@clerk/nextjs/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Service-role client (server-only).
const supabaseUrl = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
const supabase = supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

/**
 * Returns a member's contact details (email / phone / LinkedIn).
 *
 * SECURITY: contact details are only returned to signed-in users. The public
 * profile page (app/p/[slug]/page.tsx) deliberately omits these fields from its
 * serialized payload when the member keeps contact private, so the only way a
 * signed-in viewer sees them is through this authenticated route. Logged-out
 * visitors and crawlers receive a 401 and never get the values.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    if (!supabase) {
      return NextResponse.json({ error: 'Database not configured' }, { status: 503 });
    }

    const { userId } = await auth();
    if (!userId) {
      return NextResponse.json({ error: 'Authentication required' }, { status: 401 });
    }

    const { slug } = await params;

    const { data, error } = await supabase
      .from('profiles')
      .select('public_email, phone, linkedin_url, visibility_state, is_listed, is_deleted')
      .eq('slug', slug)
      .single();

    if (error || !data) {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    // Only expose contact for publicly listed, verified, non-deleted profiles,
    // matching the visibility rules enforced on the public profile page.
    if (data.is_deleted || !data.is_listed || data.visibility_state !== 'verified') {
      return NextResponse.json({ error: 'Profile not found' }, { status: 404 });
    }

    return NextResponse.json({
      public_email: data.public_email ?? null,
      phone: data.phone ?? null,
      linkedin_url: data.linkedin_url ?? null,
    });
  } catch (err) {
    console.error('Contact fetch error:', err);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
