export type Role = "student" | "alumni";
export type PostKind = "request" | "offer";

export type MatchStatus =
  | "pending" | "confirmed" | "proof_submitted" | "paid" | "completed"
  | "rejected" | "cancelled" | "expired";

export type Profile = {
  id: string;
  email: string;
  role: Role;
  name: string;
  student_no: string;
  department: string | null;
  grad_year: number | null;
  school_account: boolean;
};

/** list_posts / get_post가 돌려주는 마스킹된 글 */
export type PostCard = {
  id: string;
  kind: PostKind;
  region: string | null;
  transport: string[];
  amount: number;
  slots: number;
  slots_left: number;
  message: string | null;
  created_at: string;
  author_name: string;
  author_year: string;
  author_school: boolean;
  is_mine: boolean;
  available: boolean;
};

/** list_matched_posts가 돌려주는 글. 상대나 진행 상태 없이 매칭된 인원 수만 더한다. */
export type MatchedPost = PostCard & { matched_count: number };

/** public_stats가 돌려주는 공개 합계 */
export type PublicStats = {
  matched_amount: number;
  matched_count: number;
  open_slots: number;
  open_amount: number;
};

export type MyPost = Pick<
  PostCard,
  "id" | "kind" | "region" | "amount" | "slots" | "slots_left" | "created_at"
> & { status: "open" | "closed"; ride_id: string | null; taxi_auto_accept: boolean; auto_accept: boolean };

/** 귀가 택시 자동 수락을 켜고 끌 수 있는 내 제안 글 */
export type TaxiOffer = Pick<MyPost, "id" | "amount" | "slots" | "slots_left" | "taxi_auto_accept">;

/** 재학생은 write(쓸 수 있음)·sent(보냄), 졸업생은 new(안 읽음)·read(읽음)·hidden(운영자가 가림). 재학생에게 읽음 여부는 오지 않는다. */
export type LetterState = "write" | "sent" | "new" | "read" | "hidden";

/** get_letter가 돌려주는 편지. body는 운영자가 가렸을 때 졸업생에게만 비어 있고, share_*는 쓴 재학생에게만 온다. */
export type Letter = {
  body: string | null;
  created_at: string;
  share_ok: boolean | null;
  share_ok_at: string | null;
};

/** my_matches가 돌려주는 내 신청·매칭 */
export type MyMatch = {
  id: string;
  post_id: string | null;
  post_kind: PostKind | null;
  my_role: Role;
  initiated_by_me: boolean;
  amount: number;
  final_amount: number | null;
  status: MatchStatus;
  reject_reason: string | null;
  proof_due_at: string;
  confirmed_at: string | null;
  proof_submitted_at: string | null;
  paid_at: string | null;
  completed_at: string | null;
  created_at: string;
  counterpart_name: string | null;
  counterpart_year: string | null;
  counterpart_school: boolean | null;
  /** 졸업생이 완전 익명을 골랐는지 */
  anonymous: boolean;
  /** 귀가 택시로 이어진 매칭에만 값이 있다. ride_members는 함께 탄 인원 */
  ride_area: string | null;
  ride_members: number | null;
  ride_fare: number | null;
  /** 감사 편지 상태. 쓸 수 없는 매칭이거나 받은 편지가 없으면 null */
  letter: LetterState | null;
};

export type TaxiPhase = "before" | "open" | "after" | "off";

/** taxi_state가 돌려주는 값. 여닫는 판정은 DB가 하고 화면은 phase만 따른다. */
export type TaxiState = {
  server_now: string;
  phase: TaxiPhase;
  open_at: string;
  close_at: string;
  openchat_url: string | null;
  openchat_code: string | null;
};

export type Companion = "any" | "women" | "men";

/** list_rides가 돌려주는 방. 멤버 이름은 없다. */
export type Ride = {
  id: string;
  region: string;
  area: string;
  companion: Companion;
  depart_at: string;
  est_fare: number;
  memo: string | null;
  member_count: number;
  is_member: boolean;
};

export type RideMember = { name: string; year: string; is_host: boolean; is_me: boolean };

/** get_ride가 돌려주는 방. 멤버가 아니면 status 아래는 비어 있다. */
export type RideDetail = Ride & {
  status: "open" | "closed" | "cancelled";
  is_host: boolean;
  members: RideMember[] | null;
  /** blocked: support_blocks에 있는 요청 글이나 보낸 신청을 먼저 끝내야 택시비 지원을 신청할 수 있다. */
  support_state: "none" | "waiting" | "matched" | "other" | "blocked" | null;
  support_amount: number | null;
  support_post_id: string | null;
  support_match_id: string | null;
  support_blocks: { kind: "post" | "application"; post_id: string }[] | null;
};

export type RideMessage = {
  id: number;
  sender_name: string | null;
  is_mine: boolean;
  body: string;
  created_at: string;
};

/** list_ride_requests가 돌려주는 택시비 지원 신청. share는 신청할 때 고정된 1인 몫 */
export type RideRequest = {
  id: string;
  region: string;
  area: string;
  depart_at: string;
  member_count: number;
  est_fare: number;
  share: number;
  author_name: string;
  author_year: string;
  is_mine: boolean;
  ride_id: string | null;
  created_at: string;
};

export type Payout = {
  bank_name: string;
  account_no: string;
  account_holder: string;
  spent_amount: number;
  txn_paths: string[];
  receipt_paths: string[];
  attendance_paths: string[];
};

export type AdminDashboard = {
  settings: {
    cap_total: number;
    cap_warn: number;
    cap_per_person: number;
    paused: boolean;
    match_deadline: string;
    proof_deadline: string;
    taxi_enabled: boolean;
    taxi_open_at: string;
    taxi_close_at: string;
    openchat_url: string | null;
    openchat_code: string | null;
  };
  committed_total: number;
  counts: Partial<Record<MatchStatus, number>>;
  matches: {
    id: string;
    status: MatchStatus;
    amount: number;
    confirmed_at: string | null;
    proof_submitted_at: string | null;
    delayed: boolean;
  }[];
  reports: {
    id: string;
    target_type: "post" | "match" | "ride";
    target_id: string;
    reason: string;
    detail: string | null;
    status: "open" | "resolved";
    created_at: string;
    post_message: string | null;
    post_status: "open" | "closed" | null;
    ride_region: string | null;
    ride_area: string | null;
    ride_status: RideDetail["status"] | null;
    ride_messages: { sender_name: string | null; body: string; created_at: string }[] | null;
    /** 처리되지 않은 매칭 신고에만 온다. */
    letter: { body: string; created_at: string; hidden: boolean } | null;
  }[];
  audit: {
    id: number;
    match_id: string | null;
    action: string;
    amount: number | null;
    committed_total_after: number;
    at: string;
  }[];
};

/** 운영팀에게 보낸 편지 */
export type TeamLetter = { id: string; body: string; share_ok: boolean; created_at: string };

export type ActionState = { error?: string; ok?: string } | null;
