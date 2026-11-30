import { redirect } from "next/navigation";

// Donor banner images are managed on the Donor Banners page.
export default function AdminImagesPage() {
  redirect("/admin/banners");
}
