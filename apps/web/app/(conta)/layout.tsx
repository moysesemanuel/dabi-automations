import { apiGet } from "@/lib/api";
import type { Profile } from "@/lib/types";
import { Logo } from "@/components/logo";
import { PickerTabs } from "@/components/picker-tabs";
import { ProfileModal } from "@/components/profile-modal";
import { logout } from "../actions";

/** Casca das telas fora de uma conta (escolha da conta e seções gerais). */
export default async function ContaLayout({ children }: { children: React.ReactNode }) {
  const profile = await apiGet<Profile>("/me/profile");
  const who = profile.name ?? profile.email;
  return (
    <div className="picker">
      <header className="picker-top">
        <Logo height={40} />
        <ProfileModal name={who} email={profile.email} initial={(who.trim()[0] ?? "?").toUpperCase()} logout={logout} />
      </header>
      <div className="picker-main">
        <PickerTabs />
        {children}
      </div>
    </div>
  );
}
