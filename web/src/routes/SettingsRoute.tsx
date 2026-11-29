import { SettingsPage } from '@/components/settings/SettingsPage';

/**
 * Full-page desktop Settings & Memory Hub at `/agent/settings/:section`, sharing the same
 * atmospheric canvas and top navigation chrome as Home, Chat, and Projects.
 */
export default function SettingsRoute() {
  return <SettingsPage />;
}
