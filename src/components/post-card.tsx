import Link from "next/link";
import { KIND_LABEL, won } from "@/lib/format";
import type { PostCard } from "@/lib/types";
import { Icon } from "./icons";
import { Badge, Person } from "./ui";

/** 매칭 완료 글에 붙는 인사. 좁은 화면에서는 문장 단위로 줄을 바꾼다. */
export const Thanks = () => (
  <>
    <span className="inline-block">선배와 후배가 이어졌어요.</span>{" "}
    <span className="inline-block">함께해 주셔서 고마워요.</span>
  </>
);

type Props = {
  post: PostCard;
  /** 매칭 완료 목록의 글이면 매칭된 인원 수 */
  matched?: number;
};

export function PostSummary({ post, matched, brief = false }: Props & { brief?: boolean }) {
  const offer = post.kind === "offer";
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-ink/75">
          {matched ? KIND_LABEL[post.kind] : offer ? "1인당 지원 금액" : "필요한 교통비"}
        </p>
        <div className="flex items-center gap-1.5">
          {post.is_mine && <Badge tone="purple">내 글</Badge>}
          {matched
            ? <Badge tone="green"><Icon name="check" className="size-4" />{matched}명 매칭 완료</Badge>
            : !post.available
              ? <Badge>마감</Badge>
              : offer && <span className="text-sm font-semibold">{post.slots}명 중 {post.slots_left}명 남음</span>}
        </div>
      </div>
      <p className="mt-0.5 text-[22px] leading-snug font-extrabold text-green-10">
        {matched && offer && <span className="text-base font-bold">1인당 </span>}{won(post.amount)}
      </p>
      {!offer && (
        <p className="mt-1 text-[15px]">
          <span className="font-medium">{post.region} → 서울캠퍼스</span>
          <span className="text-ink/75"> · {post.transport.join(", ")}</span>
        </p>
      )}
      {post.message && (
        <p className={`mt-2 whitespace-pre-line text-ink/85 ${brief ? "line-clamp-3 text-[15px]" : ""}`}>{post.message}</p>
      )}
      <p className="mt-3"><Person name={post.author_name} year={post.author_year} school={post.author_school} /></p>
    </div>
  );
}

export function PostLink(props: Props) {
  return (
    <Link href={`/posts/${props.post.id}`} className="row">
      <PostSummary {...props} brief />
    </Link>
  );
}
