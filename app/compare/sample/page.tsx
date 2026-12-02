import { SiteNavigation } from "@/frontend/components/SiteNavigation";
import { WheelLandmarkReview } from "@/frontend/components/WheelLandmarkReview";

export const metadata = { title: "武汉末弯 · 双车手实拍对照 | Wuhan onboard comparison" };

export default function PublishedComparison() {
  return <><SiteNavigation /><main className="mx-auto min-w-0 max-w-[1440px] px-4 py-6 sm:px-8">
    <WheelLandmarkReview focused published />
  </main></>;
}
