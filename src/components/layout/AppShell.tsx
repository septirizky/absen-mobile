import AppHeader from "@/src/components/layout/AppHeader";
import BottomNav from "@/src/components/layout/BottomNav";
import SessionSync from "@/src/components/layout/SessionSync";

/**
 * Page shell for every signed-in screen.
 *
 * The old layout centred a fixed `max-w-sm` card on a purple gradient, so on a
 * phone the app looked like a small card floating in colour rather than an app —
 * and on a 320px device that card overflowed. Here the content is full-bleed on
 * phones and only caps its width on tablets, which is what "responsive across
 * different phones" actually needs.
 */
export default function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-slate-100">
      <SessionSync />
      <div className="mx-auto max-w-md">
        <AppHeader />
        {/* Breathing room under the header. The first card used to be pulled up into
            the header's curve, which read as cramped rather than as a deliberate overlap. */}
        <main className="pb-nav px-4 pt-5">{children}</main>
      </div>
      <BottomNav />
    </div>
  );
}
