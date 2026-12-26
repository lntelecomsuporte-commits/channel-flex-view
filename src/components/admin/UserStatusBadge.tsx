import { supabase } from "@/lib/supabaseLocal";
import { UserStatusBadgeView } from "./UserStatusBadgeView";

export const UserStatusBadge = ({ userId }: { userId: string }) => (
  <UserStatusBadgeView userId={userId} client={supabase} />
);
