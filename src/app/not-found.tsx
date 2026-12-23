import Link from "next/link";
import { Page } from "@/components/site";
import { PageTitle } from "@/components/ui";

export default function NotFound() {
  return (
    <Page>
      <PageTitle title="페이지를 찾을 수 없어요">주소가 바뀌었거나 볼 수 없는 페이지예요.</PageTitle>
      <Link href="/" className="btn btn-primary">처음으로</Link>
    </Page>
  );
}
