import { TeamCard } from "../TeamCard";
import { ForgotForm } from "../TeamForms";

export const metadata = { title: "Reset your team password | MYHitch Lens" };

export default function ForgotPasswordPage() {
  return (
    <TeamCard title="Forgot your password?" subtitle="Enter the email you sign in with. We'll email you a link to choose a new password.">
      <ForgotForm />
    </TeamCard>
  );
}
