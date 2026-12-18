// Push subscription type
export interface PushSubscriptionJSON {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export type User = { 
  _id: string; 
  name: string; 
  email: string; 
  emailVerified?: boolean;
  provider?: 'local' | 'google' | 'facebook' | 'instagram';
  avatarUrl?: string;
  ratingAvg?: number;
  ratingsCount?: number;
  reliabilityScore?: number;
  sportSkillLevels?: { sport: string; skillLevel: number }[];
  role?: 'player' | 'court';
  workingHours?: {
    [key: string]: { start: string; end: string; closed: boolean };
  };
  defaultPrice?: number;
  defaultRegistrationDeadlineHours?: number;
  // Player-specific fields
  bio?: string;
  skills?: string;
  phone?: string;
  location?: string;
  preferredSports?: string[];
  experience?: 'beginner' | 'intermediate' | 'advanced' | 'professional';
  // Gamification
  xp?: number;
  level?: number;
  badges?: { id: string; unlockedAt?: string }[];
  credits?: number;
  referredBy?: string;
  // Notification settings
  notificationEnabled?: boolean;
  notificationRadius?: number;
  /** Missing or true: new-match alerts only for preferredSports. False: every sport in radius. */
  notifyOnlyPreferredSports?: boolean;
  lastKnownLocation?: {
    lat: number;
    lng: number;
    updatedAt?: string;
  };
  pushSubscription?: PushSubscriptionJSON | null;
};

export type NearbyPlayer = {
  _id: string;
  name: string;
  avatarUrl?: string | null;
  reliabilityScore?: number;
  distance: number | null;
  locationUnknown?: boolean;
  hasPush?: boolean;
};

export type PlayerAnalytics = {
  totalRegistered: number;
  totalJoinMatch: number;
  totalReserved: number;
  totalCancelled: number;
  totalCancelledWithComment: number;
  reliabilityScore: number;
  organizerSuccessRate: number;
};

export type Field = {
  _id: string;
  name: string;
  sports: string[]; // Array of sports - one field can have multiple sports
  sport?: string; // Keep for backward compatibility (first sport from array)
  lat: number;
  lng: number;
  courtOwner?: string;
  listingOnly?: boolean;
  contactPhone?: string;
  contactEmail?: string;
  contactLabel?: string;
  address?: string;
  description?: string;
  price?: number;
  registrationDeadlineHours?: number;
  workingHours?: {
    [key: string]: { start: string; end: string; closed: boolean };
  };
};

export type PlayerCancellation = {
  playerId: Pick<User, '_id' | 'name'>;
  comment: string;
  cancelledAt: string;
};

export type PlayerPayment = {
  playerId: Pick<User, '_id' | 'name'> | string;
  paid: boolean;
  paidAt?: string;
  method?: 'cash' | 'transfer' | 'other';
};

export type InformalLocation = {
  name: string;
  lat: number;
  lng: number;
};

export type AppNotificationType =
  | 'player_joined'
  | 'match_full'
  | 'time_changed'
  | 'player_left'
  | 'reminder'
  | 'court_approved'
  | 'court_rejected'
  | 'team_ready'
  | 'slot_reserved'
  | 'rate_players';

/** In-app notification feed entry (GET /api/notifications). */
export type AppNotification = {
  _id: string;
  type: AppNotificationType;
  matchId: string;
  sport?: string;
  locationName?: string;
  matchDateTime?: string;
  playerCount?: number;
  fieldId?: string;
  createdAt: string;
  readAt?: string;
};

export type MatchQuickMessage = {
  _id: string;
  text: string;
  isPreset: boolean;
  createdAt: string;
  userId: Pick<User, '_id' | 'name'>;
};

export type Match = {
  _id: string;
  sport: string;
  fieldId?: Field; // undefined for informal matches
  isInformal?: boolean;
  informalLocation?: InformalLocation;
  informalRegistrationDeadlineHours?: number;
  dateTime: string;
  registrationDeadline: string;
  minPlayers: number;
  maxPlayers?: number;
  playersNeeded: number; // Keep for backward compatibility
  players: Pick<User, '_id' | 'name' | 'avatarUrl' | 'reliabilityScore' | 'ratingAvg'>[];
  waitlist?: Pick<User, '_id' | 'name' | 'reliabilityScore' | 'ratingAvg'>[];
  createdBy: Pick<User, '_id' | 'name' | 'reliabilityScore' | 'ratingAvg'>;
  status: 'open' | 'full' | 'completed' | 'failed' | 'otkazano';
  courtApproval?: 'pending' | 'approved' | 'rejected';
  courtApprovedBy?: string;
  courtApprovedAt?: string;
  /** Informal match: organizer confirmed the private court is booked. */
  slotReserved?: boolean;
  slotReservedAt?: string;
  description?: string; // Opis rezervacije
  playerCancellations?: PlayerCancellation[];
  noShows?: string[];
  pricePerPlayer?: number; // RSD
  playerPayments?: PlayerPayment[];
  /** Post-match ratings (only present on full match documents, e.g. "my matches"). */
  ratings?: { raterId: string | { _id: string }; ratedUserId?: string | { _id: string } }[];
};

export type PendingRatingUser = Pick<User, '_id' | 'name' | 'ratingAvg' | 'reliabilityScore'>;

export type MatchRatingStatus = {
  shouldPrompt: boolean;
  pendingUsers: PendingRatingUser[];
};


