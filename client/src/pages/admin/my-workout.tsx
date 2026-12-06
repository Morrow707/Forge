import { WorkoutPage } from "@/pages/workout";
import { OwnWeightRequired } from "@/components/own-weight-required";

export default function AdminMyWorkout() {
  return (
    <>
    <OwnWeightRequired />
    <WorkoutPage
      apiBase="/api/admin/my"
      routeBase="/admin/my"
      showComments={false}
      showReadinessBanner={false}
    />
    </>
  );
}
