import { describe, expect, it } from "vitest";
import { parseJobHtml } from "@/lib/jobs/parseJobHtml";

const jsonLd = JSON.stringify({
  "@type": "JobPosting",
  title: "Backend Developer",
  description: "<h2>Mô tả công việc</h2><ul><li>Viết API</li></ul>",
  hiringOrganization: { name: "ACME" },
});

const topCvPage = `<html><head><script type="application/ld+json">${jsonLd}</script></head><body>
<div class="box-header-job-list-info">
  <div class="list-info__content__title">Địa điểm</div>
  <div class="list-info__content__desc"><span data-original-title="&lt;p&gt;x&lt;/p&gt;"><a href="#">Hà Nội</a></span></div>
  <div class="list-info__content__title">Kinh nghiệm</div>
  <div class="list-info__content__desc">1 năm</div>
</div>
<div class="box-group-button-apply"><a class="btn">Ứng tuyển ngay</a></div>
<div class="box-job-information-detail">
  <div class="content-preview--collapsed">
    <div class="box-job-information-detail-item">
      <div class="box-job-information-detail-item__title"><h2>Tổng quan</h2></div>
      <div class="job-tags"><a>Tag</a></div>
    </div>
  </div>
  <div class="box-job-information-detail-item">
    <div class="box-job-information-detail-item__title"><h2>Mô tả công việc</h2></div>
    <div class="box-job-information-detail-item__text"><ul><li>Viết API</li></ul></div>
  </div>
  <div class="box-job-information-detail-item box-job-information-income">
    <div class="box-job-information-detail-item__title"><h2>Thu nhập</h2></div>
    <div class="box-job-information-detail-item__text"><ul>
      <li>15 - 25 triệu VND</li>
    </ul></div>
  </div>
  <div class="box-job-information-detail-item box-job-information-address-and-time">
    <h3>Thời gian làm việc</h3><ul><li>Thứ 2 - Thứ 6</li></ul>
    <div class="box-group-button-apply"><a class="btn">Ứng tuyển ngay</a></div>
    <p>Hạn ứng tuyển: 31/12/2026</p>
  </div>
  <div class="box-job-information-detail-item box-job-information-job-similar"><h2>Việc làm liên quan</h2></div>
</div>
<div class="job-detail__body-right">
  <div class="box-job-information-detail-item box-job-information-general-info">
    <h2>Thông tin chung</h2>
    <div class="box-job-information-general-info-list__item competition">
      <h3 class="box-job-information-general-info-list__item--content-title">Mức độ cạnh tranh</h3>
      <div class="box-job-information-general-info-list__item--content-desc"><a href="https://www.topcv.vn/app-download">App</a></div>
    </div>
    <div class="box-job-information-general-info-list__item">
      <h3 class="box-job-information-general-info-list__item--content-title">Cấp bậc</h3>
      <div class="box-job-information-general-info-list__item--content-desc">Nhân viên</div>
    </div>
    <div class="box-job-information-general-info-list__item">
      <h3 class="box-job-information-general-info-list__item--content-title">Học vấn</h3>
      <div class="box-job-information-general-info-list__item--content-desc">Đại học</div>
    </div>
  </div>
  <div class="box-job-detail-category">Danh mục Nghề liên quan</div>
</div>
</body></html>`;

describe("parseJobHtml", () => {
  it("reads the full TopCV page instead of the shorter JSON-LD description", () => {
    const job = parseJobHtml(topCvPage);

    expect(job.position).toBe("Backend Developer");
    expect(job.companyName).toBe("ACME");
    expect(job.jdText).toBe(
      [
        "- Địa điểm: Hà Nội\n- Kinh nghiệm: 1 năm",
        "Mô tả công việc\n\n- Viết API",
        "Thu nhập\n\n- 15 - 25 triệu VND",
        "Thời gian làm việc\n- Thứ 2 - Thứ 6",
        "Thông tin chung\n\n- Cấp bậc: Nhân viên\n- Học vấn: Đại học",
      ].join("\n\n"),
    );
  });

  it("falls back to the JSON-LD description on other sites", () => {
    const job = parseJobHtml(`<html><head><script type="application/ld+json">${jsonLd}</script></head><body>Nav</body></html>`);

    expect(job.jdText).toBe("Mô tả công việc\n- Viết API");
  });
});
