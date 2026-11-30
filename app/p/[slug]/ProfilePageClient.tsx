'use client';

import { useState, useEffect } from 'react';
import Image from 'next/image';
import { motion } from 'framer-motion';
import Link from 'next/link';
import Logo from '@/components/Logo';
import { useUser } from '@clerk/nextjs';
import { safeMap, safeLength } from '@/lib/safe';
import { getCountryName } from '@/lib/constants/countries';
import MobileNav from '@/components/MobileNav';
import ProfileJsonLd from '@/components/ProfileJsonLd';
import { normalizeUrl } from '@/lib/utils/url';

interface License {
  id: string;
  license_kind: string;
  license_number: string;
  issuing_authority: string;
  state?: string;
  expires_on?: string;
  board_profile_url?: string;
  status: string;
}

// Note: intentionally no cert_number here -- the public profile route never
// selects it (see app/p/[slug]/page.tsx), so it must never appear in this
// client-rendered shape either.
interface Certification {
  id: string;
  kind: string;
  issuer?: string;
  expires_on?: string;
  status: string;
}

interface Profile {
  id: string;
  slug: string;
  first_name: string;
  last_name: string;
  headline: string;
  bio: string;
  credential_type: string;
  firm_name: string;
  public_email: string;
  phone: string;
  website_url: string;
  linkedin_url: string;
  accepting_work: boolean;
  verified: boolean;
  public_contact: boolean;
  works_multistate: boolean;
  works_international: boolean;
  countries: string[];
  specializations: string[];
  industries?: string[];
  states: string[];
  software: string[];
  other_software: string[];
  opportunities: string;
  licenses?: License[];
  certifications?: Certification[];
  professional_roles?: ('tax_pro' | 'bookkeeper')[];
  avatar_url: string | null;
  years_experience?: string;
  entity_revenue_range?: string;
  primary_location?: {
    country: string;
    state: string | null;
    city: string | null;
    display_name: string | null;
  };
  visibility_state: 'hidden' | 'pending_verification' | 'verified' | 'rejected';
  is_listed?: boolean;
  created_at?: string;
  profile_locations?: any[];
  profile_type?: 'tax_professional' | 'firm_admin';
}

interface Specialization {
  id: string;
  slug: string;
  label: string;
  group_key: string;
}

interface SpecializationGroup {
  key: string;
  label: string;
  items: Specialization[];
}

interface ProfilePageClientProps {
  profile: Profile;
}

interface RelatedProfile {
  id: string;
  slug: string;
  first_name: string;
  last_name: string;
  credential_type: string;
  headline: string;
  bio: string;
  avatar_url: string | null;
  firm_name: string;
}

export default function ProfilePageClient({ profile }: ProfilePageClientProps) {
  const { user, isLoaded, isSignedIn } = useUser();
  const [specializationGroups, setSpecializationGroups] = useState<SpecializationGroup[]>([]);
  const [isAdminView, setIsAdminView] = useState(false);
  const [connectionState, setConnectionState] = useState<{ status: string; connectionId?: string; isRequester?: boolean } | null>(null);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isVerifying, setIsVerifying] = useState(false);
  const [userFirm, setUserFirm] = useState<{ name: string; slug: string } | null>(null);
  const [relatedProfiles, setRelatedProfiles] = useState<RelatedProfile[]>([]);
  // Contact details for private-contact profiles are not shipped in the page
  // payload (see app/p/[slug]/page.tsx). Signed-in viewers load them here from
  // the authenticated endpoint.
  const [contactInfo, setContactInfo] = useState<{ public_email: string | null; phone: string | null; linkedin_url: string | null } | null>(null);

  // Helper function to format date as MM/YYYY
  const formatMMYYYY = (dateString: string) => {
    if (!dateString) return '';
    const date = new Date(dateString);
    return date.toLocaleDateString('en-US', { month: '2-digit', year: 'numeric' });
  };

  // Handle verification actions
  const handleVerification = async (action: 'approve' | 'reject') => {
    if (!profile || !isAdminView) return;
    
    setIsVerifying(true);
    try {
      const response = await fetch(`/api/admin/verifications/${profile.id}/${action}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
      });

      if (response.ok) {
        // Refresh the profile data to show updated status
        window.location.reload();
      } else {
        console.error('Verification failed:', response.statusText);
        alert('Verification failed. Please try again.');
      }
    } catch (error) {
      console.error('Error during verification:', error);
      alert('An error occurred. Please try again.');
    } finally {
      setIsVerifying(false);
    }
  };

  useEffect(() => {
    // Check if this is an admin view
    const urlParams = new URLSearchParams(window.location.search);
    const adminParam = urlParams.get('admin');
    const isAdmin = adminParam === 'true';
    setIsAdminView(isAdmin);
    
    console.log('🔍 Profile loaded:', { 
      id: profile?.id, 
      specializations: profile?.specializations,
      software: profile?.software 
    });
    
    fetchSpecializations();
    
    // Check connection status if user is signed in
    if (isSignedIn && user) {
      checkConnectionStatus(profile.id);
    }
  }, [isSignedIn, profile.id, profile.software, profile.specializations, user]);

  // Fetch contact details for signed-in viewers when the profile keeps contact
  // private (in that case the server omits email/phone/LinkedIn from props).
  useEffect(() => {
    if (!isLoaded || !isSignedIn || !user) return;
    if (profile.public_contact) return; // public contact is already in props
    if (contactInfo) return;
    let cancelled = false;
    fetch(`/api/profile/${profile.slug}/contact`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => { if (data && !cancelled) setContactInfo(data); })
      .catch((error) => console.error('Error fetching contact info:', error));
    return () => { cancelled = true; };
  }, [isLoaded, isSignedIn, user, profile.public_contact, profile.slug, contactInfo]);

  // Fetch firm information if user is a firm member
  useEffect(() => {
    const fetchFirmInfo = async () => {
      if (profile.profile_type === 'firm_admin') {
        try {
          const response = await fetch(`/api/profile-firm?profile_id=${profile.id}`);
          if (response.ok) {
            const data = await response.json();
            if (data.firm) {
              setUserFirm({ name: data.firm.name, slug: data.firm.slug });
            }
          }
        } catch (error) {
          console.error('Error fetching firm info:', error);
        }
      }
    };

    fetchFirmInfo();
  }, [profile.id, profile.profile_type]);

  // Fetch related profiles for SEO internal linking
  useEffect(() => {
    const fetchRelatedProfiles = async () => {
      try {
        const response = await fetch(`/api/profiles/${profile.id}/related`);
        if (response.ok) {
          const data = await response.json();
          setRelatedProfiles(data.relatedProfiles || []);
        }
      } catch (error) {
        console.error('Error fetching related profiles:', error);
      }
    };

    if (profile.visibility_state === 'verified') {
      fetchRelatedProfiles();
    }
  }, [profile.id, profile.visibility_state]);

  const fetchSpecializations = async () => {
    try {
      const response = await fetch('/api/specializations');
      if (response.ok) {
        const data = await response.json();
        setSpecializationGroups(data);
      }
    } catch (error) {
      console.error('Error fetching specializations:', error);
    }
  };

  // Determine if contact info should be shown
  const shouldShowContactInfo = () => {
    if (!profile) return false;
    // Only show contact info if user is authenticated AND signed in
    return isLoaded && isSignedIn && user;
  };

  const checkConnectionStatus = async (profileId: string) => {
    try {
      const response = await fetch(`/api/connections/status?otherProfileId=${profileId}`);
      if (response.ok) {
        const data = await response.json();
        setConnectionState(data);
      }
    } catch (error) {
      console.error('Status check error:', error);
    }
  };

  const handleConnect = async (profileId: string) => {
    try {
      const response = await fetch('/api/connections/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipientProfileId: profileId })
      });

      if (response.ok) {
        const data = await response.json();
        setConnectionState({ status: 'pending', connectionId: data.connection.id, isRequester: true });
      } else {
        const error = await response.json();
        if (error.error === 'Connection already exists') {
          setConnectionState({ 
            status: error.connection.status, 
            connectionId: error.connection.id,
            isRequester: error.connection.requester_profile_id === profileId
          });
        } else {
          console.error('Connection failed:', error);
        }
      }
    } catch (error) {
      console.error('Connection error:', error);
    }
  };

  const handleAcceptConnection = async (connectionId: string) => {
    try {
      const response = await fetch(`/api/connect/${connectionId}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision: 'accepted' })
      });

      if (response.ok) {
        // Refresh connection status
        if (profile) {
          checkConnectionStatus(profile.id);
        }
      } else {
        console.error('Failed to accept connection');
      }
    } catch (error) {
      console.error('Accept connection error:', error);
    }
  };

  // Create a mapping from display labels to database slugs
  const createLabelToSlugMap = () => {
    const labelToSlugMap: { [key: string]: string } = {};
    specializationGroups.forEach(group => {
      group.items.forEach(item => {
        labelToSlugMap[item.label] = item.slug;
      });
    });
    return labelToSlugMap;
  };

  // Group profile specializations by their groups
  const getGroupedProfileSpecializations = () => {
    if (!profile || !specializationGroups.length) {
      console.log('🔍 Specializations: Missing profile or groups', { 
        hasProfile: !!profile, 
        groupsLength: specializationGroups.length,
        profileSpecializations: profile?.specializations,
        profileId: profile?.id
      });
      return [];
    }
    
    // Profile specializations can be either labels or slugs, so we need to match both
    const profileSpecializations = profile.specializations || [];
    console.log('🔍 Specializations: Processing', { 
      profileSpecializations, 
      profileSpecializationsLength: profileSpecializations.length,
      groupsCount: specializationGroups.length,
      firstGroup: specializationGroups[0]?.items?.slice(0, 3),
      firstGroupItems: specializationGroups[0]?.items?.length
    });
    
    const grouped = specializationGroups.map(group => ({
      ...group,
      items: group.items.filter(spec => 
        // Match by slug (e.g., "chart_of_accounts_design")
        profileSpecializations.includes(spec.slug) ||
        // Match by label (e.g., "Chart of Accounts Design")
        profileSpecializations.includes(spec.label) ||
        // Match group label (e.g., "Bookkeeping & Close")
        profileSpecializations.includes(group.label)
      )
    })).filter(group => group.items.length > 0);
    
    console.log('🔍 Specializations: Result', { 
      groupedCount: grouped.length, 
      grouped,
      hasMatches: grouped.some(g => g.items.length > 0)
    });
    
    return grouped;
  };

  return (
    <div className="min-h-screen bg-gradient-to-b from-white to-slate-50">
      {/* Header */}
      <header className="sticky top-0 z-30 backdrop-blur bg-white/70 border-b border-slate-200">
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8 py-3 flex items-center justify-between">
          <Logo />
          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600">
            <Link href="/" className="hover:text-slate-900">Home</Link>
            <Link href="/search" className="hover:text-slate-900">Search</Link>
            {isAdminView && (
              <>
                <Link href="/admin" className="hover:text-slate-900">Admin</Link>
                <Link href="/admin/profiles" className="hover:text-slate-900">Profiles</Link>
              </>
            )}
          </nav>
          <div className="flex items-center gap-4">
            {/* Mobile Menu Button */}
            <button
              onClick={() => setIsMobileNavOpen(true)}
              className="md:hidden p-2 rounded-lg hover:bg-slate-100 transition-colors"
              aria-label="Open menu"
            >
              <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8 py-8">
        {/* Admin Banner */}
        {isAdminView && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-6"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 bg-blue-100 rounded-full flex items-center justify-center">
                  <svg className="w-5 h-5 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </div>
                <div>
                  <h3 className="font-semibold text-blue-900">Admin View Mode</h3>
                  <p className="text-sm text-blue-700">You are viewing this profile as an administrator</p>
                </div>
              </div>
              <div className="flex gap-2">
                {/* Verification buttons for pending profiles */}
                {profile.visibility_state === 'pending_verification' && (
                  <>
                    <button
                      onClick={() => handleVerification('approve')}
                      disabled={isVerifying}
                      className="inline-flex items-center px-3 py-2 text-sm font-medium text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors disabled:opacity-50"
                    >
                      {isVerifying ? 'Processing...' : '✓ Approve'}
                    </button>
                    <button
                      onClick={() => {
                        const reason = prompt('Reason for rejection (optional):');
                        if (reason !== null) {
                          handleVerification('reject');
                        }
                      }}
                      disabled={isVerifying}
                      className="inline-flex items-center px-3 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors disabled:opacity-50"
                    >
                      {isVerifying ? 'Processing...' : '✗ Reject'}
                    </button>
                  </>
                )}
                
                <Link
                  href={`/admin/profiles/${profile.id}/edit`}
                  className="inline-flex items-center px-3 py-2 text-sm font-medium text-blue-700 bg-blue-100 rounded-lg hover:bg-blue-200 transition-colors"
                >
                  Edit Profile
                </Link>
                <Link
                  href="/admin/profiles"
                  className="inline-flex items-center px-3 py-2 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors"
                >
                  Back to Profiles
                </Link>
              </div>
            </div>
            
            {/* Admin Information Panel */}
            <div className="mt-4 pt-4 border-t border-blue-200">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <span className="text-blue-600 font-medium">Profile ID:</span>
                  <p className="text-blue-800 font-mono text-xs">{profile.id}</p>
                </div>
                <div>
                  <span className="text-blue-600 font-medium">Status:</span>
                  <p className={`font-medium ${
                    profile.visibility_state === 'verified' ? 'text-emerald-600' :
                    profile.visibility_state === 'pending_verification' ? 'text-amber-600' :
                    profile.visibility_state === 'rejected' ? 'text-red-600' :
                    'text-slate-600'
                  }`}>
                    {profile.visibility_state.replace('_', ' ')}
                  </p>
                </div>
                <div>
                  <span className="text-blue-600 font-medium">Listed:</span>
                  <p className={`font-medium ${profile.is_listed ? 'text-emerald-600' : 'text-slate-600'}`}>
                    {profile.is_listed ? 'Yes' : 'No'}
                  </p>
                </div>
                <div>
                  <span className="text-blue-600 font-medium">Created:</span>
                  <p className="text-blue-800">{profile.created_at ? new Date(profile.created_at).toLocaleDateString() : 'Unknown'}</p>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* Profile Header */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-white rounded-3xl border border-slate-200 p-6 sm:p-8 mb-8"
        >
          <div className="flex flex-col sm:flex-row items-center sm:items-start gap-6 text-center sm:text-left">
            {/* Avatar */}
            <div className="flex-shrink-0">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-slate-100 flex items-center justify-center text-xl sm:text-2xl font-semibold text-slate-600">
                {profile.first_name[0]}{profile.last_name[0]}
              </div>
            </div>

            {/* Profile Info */}
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 sm:gap-3 mb-3">
                <h1 className="text-2xl sm:text-3xl font-semibold text-slate-900 flex items-center gap-2">
                  {profile.profile_type === 'firm_admin' && (
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded bg-gradient-to-br from-yellow-400 via-amber-500 to-yellow-600 border-2 border-yellow-500 shadow-md" title="Premium Firm Member">
                      <svg className="w-3 h-3 text-white" fill="currentColor" viewBox="0 0 20 20">
                        <path d="M9.049 2.927c.3-.921 1.603-.921 1.902 0l1.07 3.292a1 1 0 00.95.69h3.462c.969 0 1.371 1.24.588 1.81l-2.8 2.034a1 1 0 00-.364 1.118l1.07 3.292c.3.921-.755 1.688-1.54 1.118l-2.8-2.034a1 1 0 00-1.175 0l-2.8 2.034c-.784.57-1.838-.197-1.539-1.118l1.07-3.292a1 1 0 00-.364-1.118L2.98 8.72c-.783-.57-.38-1.81.588-1.81h3.461a1 1 0 00.951-.69l1.07-3.292z" />
                      </svg>
                    </span>
                  )}
                  {profile.first_name} {profile.last_name}, {profile.credential_type}
                </h1>
                {profile.verified && (
                  <span className="inline-flex items-center px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-medium bg-emerald-100 text-emerald-700">
                    ✓ Verified
                  </span>
                )}
                <span className="inline-flex items-center px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-medium bg-slate-100 text-slate-700">
                  {profile.credential_type}
                </span>
                {profile.professional_roles && profile.professional_roles.length > 0 && (
                  <span className="inline-flex items-center px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-medium bg-indigo-100 text-indigo-700">
                    {profile.professional_roles.includes('tax_pro') && profile.professional_roles.includes('bookkeeper')
                      ? 'Tax Pro & Bookkeeper'
                      : profile.professional_roles.includes('bookkeeper')
                      ? 'Bookkeeper'
                      : 'Tax Pro'}
                  </span>
                )}
                {profile.works_multistate && (
                  <span className="inline-flex items-center px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-medium bg-blue-100 text-blue-700">
                    Multi-State
                  </span>
                )}
                {profile.works_international && (
                  <span className="inline-flex items-center px-2 sm:px-3 py-1 rounded-full text-xs sm:text-sm font-medium bg-purple-100 text-purple-700">
                    International
                  </span>
                )}
              </div>

              <p className="text-lg sm:text-xl text-slate-600 font-medium mb-2">{profile.headline}</p>
              
              {profile.firm_name && !userFirm && (
                <p className="text-slate-500 mb-3">{profile.firm_name}</p>
              )}
              
              {userFirm && (
                <Link 
                  href={`/f/${userFirm.slug}`}
                  className="inline-flex items-center gap-1 text-slate-700 hover:text-amber-700 font-medium mb-3 transition-colors"
                >
                  🏢 {userFirm.name}
                  <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                  </svg>
                </Link>
              )}

              <div className="flex flex-col sm:flex-row items-center sm:items-center gap-2 sm:gap-4 text-sm text-slate-500 mb-6">
                {/* Primary Location */}
                {profile.primary_location && (
                  <span>
                    📍 {profile.primary_location.city && profile.primary_location.state ? (
                      `${profile.primary_location.city}, ${profile.primary_location.state}`
                    ) : profile.primary_location.state ? (
                      profile.primary_location.state
                    ) : profile.primary_location.city ? (
                      profile.primary_location.city
                    ) : (
                      getCountryName(profile.primary_location.country)
                    )}
                  </span>
                )}
                <span>
                  {profile.works_multistate ? (
                    profile.states && profile.states.length > 0 ? (
                      `Multi-state (${profile.states.length} state${profile.states.length !== 1 ? 's' : ''})`
                    ) : (
                      'Multi-state'
                    )
                  ) : (
                    profile.states && profile.states.length > 0 ? (
                      `${profile.states.length} state${profile.states.length !== 1 ? 's' : ''}`
                    ) : 'Not specified'
                  )}
                </span>
                <span className={profile.accepting_work ? 'text-emerald-600' : 'text-slate-400'}>
                  {profile.accepting_work ? 'Accepting work' : 'Not accepting work'}
                </span>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col sm:flex-row gap-3 justify-center sm:justify-start">
                {profile.accepting_work && isSignedIn && (
                  <>
                    {/* Connect/Accept Button */}
                    {connectionState?.status === 'pending' && connectionState?.isRequester ? (
                      <button 
                        disabled
                        className="inline-flex items-center justify-center rounded-xl bg-yellow-100 text-yellow-700 border-yellow-200 px-4 sm:px-6 py-3 text-sm font-medium cursor-default"
                      >
                        Request Sent
                      </button>
                    ) : connectionState?.status === 'pending' && !connectionState?.isRequester ? (
                      <button 
                        onClick={() => handleAcceptConnection(connectionState.connectionId!)}
                        className="inline-flex items-center justify-center rounded-xl bg-green-600 text-white px-4 sm:px-6 py-3 text-sm font-medium hover:bg-green-700 transition-colors"
                      >
                        Accept Request
                      </button>
                    ) : connectionState?.status === 'accepted' ? (
                      <button 
                        disabled
                        className="inline-flex items-center justify-center rounded-xl bg-green-100 text-green-700 border-green-200 px-4 sm:px-6 py-3 text-sm font-medium cursor-default"
                      >
                        Connected
                      </button>
                    ) : (
                      <button 
                        onClick={() => handleConnect(profile.id)}
                        className="inline-flex items-center justify-center rounded-xl bg-slate-900 text-white px-4 sm:px-6 py-3 text-sm font-medium hover:bg-slate-800 transition-colors"
                      >
                        Connect
                      </button>
                    )}

                    {/* Message Button for Connected Users */}
                    {connectionState?.status === 'accepted' && (
                      <Link
                        href={`/messages/${connectionState.connectionId}`}
                        className="inline-flex items-center justify-center rounded-xl bg-blue-600 text-white px-4 sm:px-6 py-3 text-sm font-medium hover:bg-blue-700 transition-colors"
                      >
                        Message
                      </Link>
                    )}
                  </>
                )}
                
                <Link
                  href={(() => {
                    const params = new URLSearchParams();
                    if (profile.credential_type) params.set('credential_type', profile.credential_type);
                    if (profile.states && profile.states.length > 0) params.set('state', profile.states[0]);
                    if (profile.specializations && profile.specializations.length > 0) {
                      profile.specializations.slice(0, 2).forEach(spec => params.append('specialization', spec));
                    }
                    params.set('accepting_work', 'true');
                    const queryString = params.toString();
                    return queryString ? `/search?${queryString}` : '/search';
                  })()}
                  className="inline-flex items-center justify-center rounded-xl border border-slate-300 text-slate-700 px-4 sm:px-6 py-3 text-sm font-medium hover:bg-slate-50 transition-colors"
                >
                  Find Similar
                </Link>
              </div>
            </div>
          </div>
        </motion.div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:gap-8">
          {/* Main Content */}
          <div className="lg:col-span-2 space-y-6">
            {/* Bio */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.1 }}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
            >
              <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4">About</h2>
              <p className="text-slate-600 leading-relaxed">{profile.bio}</p>
              {profile.opportunities && (
                <div className="mt-4 pt-4 border-t border-slate-200">
                  <h3 className="text-sm font-medium text-slate-700 mb-2">Opportunities & Goals</h3>
                  <p className="text-slate-600 text-sm">{profile.opportunities}</p>
                </div>
              )}
            </motion.div>

            {/* Experience & Expertise - Only show if there's actual data */}
            {(profile.years_experience || profile.entity_revenue_range) && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 }}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
              >
                <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4">Experience & Expertise</h2>
                <div className="space-y-3">
                  {profile.years_experience && (
                    <div>
                      <p className="text-sm text-slate-500 mb-1">Years of Tax Experience</p>
                      <p className="text-slate-900 font-medium">
                        {profile.years_experience === '31+' ? '31+ years' : `${profile.years_experience} years`}
                      </p>
                    </div>
                  )}
                  {profile.entity_revenue_range && (
                    <div>
                      <p className="text-sm text-slate-500 mb-1">Typical Entity Client Size</p>
                      <p className="text-slate-900 font-medium">{profile.entity_revenue_range}</p>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* Specializations */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.2 }}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
            >
              <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4">Specializations</h2>
              {getGroupedProfileSpecializations().length > 0 ? (
                <div className="space-y-4">
                  {getGroupedProfileSpecializations().map((group) => (
                    <div key={group.key} className="space-y-2">
                      <h3 className="text-sm font-medium text-slate-600 uppercase tracking-wide">
                        {group.label}
                      </h3>
                      <div className="flex flex-wrap gap-2">
                        {group.items.map((spec) => (
                          <span
                            key={spec.slug}
                            className="inline-flex items-center px-3 py-2 rounded-xl text-sm font-medium bg-blue-100 text-blue-700"
                          >
                            {spec.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-slate-500 text-center py-4">No specializations listed</p>
              )}
            </motion.div>

            {/* Software & Tools */}
            {((profile.software && profile.software.length > 0) || (profile.other_software && profile.other_software.length > 0)) && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.25 }}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
              >
                <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4">Software & Tools</h2>
                <div className="space-y-3">
                  {profile.software && profile.software.length > 0 && (
                    <div>
                      <h3 className="text-sm font-medium text-slate-600 mb-2">Standard Software</h3>
                      <div className="flex flex-wrap gap-2">
                        {safeMap(profile.software, softwareSlug => (
                          <span
                            key={softwareSlug}
                            className="inline-flex items-center px-3 py-2 rounded-xl text-sm font-medium bg-green-100 text-green-700"
                          >
                            {softwareSlug.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                  {profile.other_software && profile.other_software.length > 0 && (
                    <div>
                      <h3 className="text-sm font-medium text-slate-600 mb-2">Other Tools</h3>
                      <div className="flex flex-wrap gap-2">
                        {safeMap(profile.other_software, tool => (
                          <span
                            key={tool}
                            className="inline-flex items-center px-3 py-2 rounded-xl text-sm font-medium bg-slate-100 text-slate-700"
                          >
                            {tool}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {/* Industries served */}
            {profile.industries && profile.industries.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.27 }}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
              >
                <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4">Industries Served</h2>
                <div className="flex flex-wrap gap-2">
                  {safeMap(profile.industries, industrySlug => (
                    <span
                      key={industrySlug}
                      className="inline-flex items-center px-3 py-2 rounded-xl text-sm font-medium bg-amber-100 text-amber-700"
                    >
                      {industrySlug.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
                    </span>
                  ))}
                </div>
              </motion.div>
            )}

            {/* Certifications (self-reported; admin review is future work) */}
            {profile.certifications && profile.certifications.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.28 }}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
              >
                <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4">Certifications</h2>
                <div className="flex flex-wrap gap-2">
                  {profile.certifications.map((cert) => (
                    <span
                      key={cert.id}
                      className="inline-flex items-center px-3 py-2 rounded-xl text-sm font-medium bg-sky-100 text-sky-700"
                      title={cert.expires_on ? `Expires ${cert.expires_on}` : undefined}
                    >
                      {cert.kind.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase())}
                      {cert.issuer ? ` · ${cert.issuer}` : ''}
                    </span>
                  ))}
                </div>
                <p className="text-xs text-slate-500 mt-3">Self-reported by the professional</p>
              </motion.div>
            )}

            {/* International Countries */}
            {profile.works_international && profile.countries && profile.countries.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 }}
                className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
              >
                <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4">International Work</h2>
                <div className="flex flex-wrap gap-2">
                  {safeMap(profile.countries, countryCode => (
                    <span
                      key={countryCode}
                      className="inline-flex items-center px-3 py-2 rounded-xl text-sm font-medium bg-purple-100 text-purple-700"
                    >
                      {getCountryName(countryCode)}
                    </span>
                  ))}
                </div>
              </motion.div>
            )}
          </div>

          {/* Sidebar */}
          <div className="space-y-6">
            {/* Contact Information */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
            >
              <h3 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">Contact</h3>
              
              {/* Website URL - Always visible */}
              {profile.website_url && (
                <div className="p-3 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors mb-3">
                  <p className="text-sm text-slate-500 mb-1">Website</p>
                  <a
                    href={normalizeUrl(profile.website_url)}
                    target="_blank"
                    rel="nofollow noopener noreferrer"
                    className="text-slate-900 hover:text-slate-700 break-all flex items-center gap-1"
                  >
                    {profile.firm_name || normalizeUrl(profile.website_url).replace(/^https?:\/\//, '')}
                    <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                    </svg>
                  </a>
                </div>
              )}

              {shouldShowContactInfo() ? (
                <div className="space-y-3">
                  {(profile.public_email || contactInfo?.public_email) && (
                    <div className="p-3 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors">
                      <p className="text-sm text-slate-500 mb-1">Email</p>
                      <a
                        href={`mailto:${profile.public_email || contactInfo?.public_email}`}
                        className="text-slate-900 hover:text-slate-700 break-all"
                      >
                        {profile.public_email || contactInfo?.public_email}
                      </a>
                    </div>
                  )}

                  {(profile.phone || contactInfo?.phone) && (
                    <div className="p-3 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors">
                      <p className="text-sm text-slate-500 mb-1">Phone</p>
                      <a
                        href={`tel:${profile.phone || contactInfo?.phone}`}
                        className="text-slate-900 hover:text-slate-700"
                      >
                        {profile.phone || contactInfo?.phone}
                      </a>
                    </div>
                  )}

                  {(profile.linkedin_url || contactInfo?.linkedin_url) && (
                    <div className="p-3 rounded-lg bg-slate-50 hover:bg-slate-100 transition-colors">
                      <p className="text-sm text-slate-500 mb-1">LinkedIn</p>
                      <a
                        href={profile.linkedin_url || contactInfo?.linkedin_url || '#'}
                        target="_blank"
                        rel="nofollow noopener noreferrer"
                        className="text-slate-900 hover:text-slate-700 flex items-center gap-1"
                      >
                        View Profile
                        <svg className="w-3 h-3 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
                        </svg>
                      </a>
                    </div>
                  )}
                </div>
              ) : (
                <div className="text-center py-6">
                  <div className="text-slate-400 mb-3">
                    <svg className="w-12 h-12 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 4.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                    </svg>
                  </div>
                  <p className="text-slate-600 font-medium mb-2">Contact information is private</p>
                  <p className="text-sm text-slate-500 mb-4">
                    Sign in to view contact details, or the profile owner can make their contact info public.
                  </p>
                  <Link
                    href="/sign-in"
                    className="inline-flex items-center justify-center rounded-xl bg-slate-900 text-white px-4 py-2 text-sm font-medium hover:bg-slate-800 transition-colors"
                  >
                    Sign In to View
                  </Link>
                </div>
              )}
            </motion.div>

            {/* Verification Status */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.4 }}
              className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6"
            >
              <h3 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">Verification</h3>
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  {profile.visibility_state === 'verified' ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  ) : (
                    <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  )}
                  <span className={`text-sm ${profile.visibility_state === 'verified' ? 'text-slate-600' : 'text-slate-400'}`}>
                    Credential verified
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {profile.visibility_state === 'verified' ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  ) : (
                    <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  )}
                  <span className={`text-sm ${profile.visibility_state === 'verified' ? 'text-slate-600' : 'text-slate-400'}`}>
                    Background checked
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {profile.visibility_state === 'verified' ? (
                    <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                  ) : (
                    <svg className="w-4 h-4 text-slate-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                    </svg>
                  )}
                  <span className={`text-sm ${profile.visibility_state === 'verified' ? 'text-slate-600' : 'text-slate-400'}`}>
                    Professional verified
                  </span>
                </div>
              </div>
              
              {/* Status message for non-verified users */}
              {profile.visibility_state !== 'verified' && (
                <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <p className="text-sm text-amber-800">
                    {profile.visibility_state === 'pending_verification' 
                      ? 'Verification in progress - this profile is under review'
                      : profile.visibility_state === 'rejected'
                      ? 'Verification was rejected - this profile needs to be resubmitted'
                      : 'This profile has not been verified yet'
                    }
                  </p>
                </div>
              )}
            </motion.div>
          </div>
        </div>
      </div>

      {/* Related Profiles Section - SEO Internal Linking */}
      {relatedProfiles.length > 0 && profile.visibility_state === 'verified' && (
        <div className="border-t border-slate-200 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12">
            <h2 className="text-2xl font-bold text-slate-900 mb-6">
              Related Professionals
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {relatedProfiles.map((relatedProfile) => (
                <Link 
                  key={relatedProfile.id}
                  href={`/p/${relatedProfile.slug}`}
                  className="block p-6 bg-white border border-slate-200 rounded-xl hover:shadow-lg hover:border-slate-300 transition-all"
                >
                  <div className="flex items-center gap-4 mb-3">
                    {relatedProfile.avatar_url ? (
                      <Image
                        src={relatedProfile.avatar_url}
                        alt={`${relatedProfile.first_name} ${relatedProfile.last_name}`}
                        width={48}
                        height={48}
                        className="w-12 h-12 rounded-full object-cover"
                      />
                    ) : (
                      <div className="w-12 h-12 bg-slate-100 rounded-full flex items-center justify-center">
                        <span className="text-slate-600 font-medium text-lg">
                          {relatedProfile.first_name.charAt(0)}{relatedProfile.last_name.charAt(0)}
                        </span>
                      </div>
                    )}
                    <div>
                      <h3 className="font-semibold text-slate-900">
                        {relatedProfile.first_name} {relatedProfile.last_name}
                      </h3>
                      <p className="text-sm text-slate-600">
                        {relatedProfile.credential_type}
                      </p>
                    </div>
                  </div>
                  {relatedProfile.firm_name && (
                    <p className="text-xs text-slate-500 mb-2">
                      {relatedProfile.firm_name}
                    </p>
                  )}
                  <p className="text-sm text-slate-600 line-clamp-2">
                    {relatedProfile.headline || relatedProfile.bio || `${relatedProfile.credential_type} providing professional tax services`}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Mobile Navigation */}
      <MobileNav isOpen={isMobileNavOpen} onClose={() => setIsMobileNavOpen(false)} />
    </div>
  );
}
