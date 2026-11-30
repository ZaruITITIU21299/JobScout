import { describe, expect, it } from "vitest";
import { evaluateRules, excerptAround, outcomeForScore } from "@/lib/scam/engine";
import { RULE_SET, ruleSetSchema, type RuleSet } from "@/lib/scam/ruleConfig";

const firedIds = (jdText: string, title = "Nhân viên văn phòng") =>
  evaluateRules({ title, jdText }).hits.map((h) => h.ruleId);

type Case = { name: string; jd: string; title?: string; fires: boolean };

// Positive, negative and edge case for every rule (30-testing.mdc).
const CASES: Record<string, Case[]> = {
  R01: [
    { name: "fee_before_starting", jd: "Ứng viên cần đóng phí đào tạo 500.000đ trước khi nhận việc.", fires: true },
    { name: "employer_pays_insurance", jd: "Công ty đóng bảo hiểm xã hội đầy đủ.", fires: false },
    { name: "text_without_accents", jd: "Ung vien dong phi 300k truoc khi di lam.", fires: true },
  ],
  R02: [
    { name: "high_salary_no_experience", jd: "Thu nhập 25 - 30 triệu/tháng. Không cần kinh nghiệm, được đào tạo.", fires: true },
    { name: "normal_salary_no_experience", jd: "Lương 8 - 10 triệu. Không cần kinh nghiệm.", fires: false },
    { name: "sales_target_is_not_salary", jd: "Doanh số 100 triệu/tháng. Không cần kinh nghiệm.", fires: false },
    { name: "usd_salary_in_english", jd: "Salary up to $1,500 per month. No experience required.", fires: true },
    { name: "hype_without_number", jd: "Thu nhập khủng cho người chưa có kinh nghiệm.", fires: true },
  ],
  R03: [
    { name: "office_title_sales_work", jd: "Đạt doanh số hàng tháng, thưởng hoa hồng hấp dẫn.", fires: true },
    { name: "sales_title_sales_work", title: "Nhân viên kinh doanh", jd: "Đạt doanh số hàng tháng, thưởng hoa hồng hấp dẫn.", fires: false },
    { name: "one_sales_term_is_not_enough", title: "Frontend Developer", jd: "Thưởng theo KPI dự án.", fires: false },
  ],
  R04: [
    { name: "downline_and_passive_income", jd: "Phát triển tuyến dưới để có thu nhập thụ động.", fires: true },
    { name: "building_software_systems", jd: "Xây dựng hệ thống backend với Node.js.", fires: false },
    { name: "english_mlm_phrase", jd: "Join us and achieve financial freedom.", fires: true },
  ],
  R05: [
    { name: "tasks_and_top_up", jd: "Làm nhiệm vụ online, nạp tiền để nhận thưởng.", fires: true },
    { name: "normal_assigned_tasks", jd: "Hoàn thành nhiệm vụ được giao đúng hạn.", fires: false },
    { name: "paid_video_likes", jd: "Like video TikTok mỗi ngày.", fires: true },
  ],
  R06: [
    { name: "id_photo_over_chat", jd: "Gửi ảnh CCCD qua Zalo để được duyệt hồ sơ.", fires: true },
    { name: "id_copy_in_person", jd: "Hồ sơ gồm bản sao CCCD, nộp trực tiếp tại văn phòng.", fires: false },
    { name: "bank_account_requested", jd: "Cung cấp số tài khoản ngân hàng để nhận lương thử việc.", fires: true },
  ],
  R07: [
    { name: "easy_money_promise", jd: "Việc nhẹ lương cao, làm giàu nhanh.", fires: true },
    { name: "competitive_salary", jd: "Mức lương cạnh tranh, thưởng theo năng lực.", fires: false },
    { name: "earn_per_day_in_english", jd: "Earn $200 per day from home.", fires: true },
  ],
  R08: [
    { name: "income_guarantee", jd: "Cam kết thu nhập 15 triệu/tháng.", fires: true },
    { name: "stable_income_review", jd: "Thu nhập ổn định, đánh giá lương hàng năm.", fires: false },
    { name: "guaranteed_amount_short_form", jd: "Bao lương 10 triệu tháng đầu.", fires: true },
  ],
  R09: [
    { name: "forex_investing", jd: "Đầu tư forex cùng chuyên gia.", fires: true },
    { name: "banking_software", jd: "Phát triển ứng dụng thanh toán cho ngân hàng.", fires: false },
    { name: "crypto_exchange_support", jd: "Hỗ trợ khách hàng trên sàn tiền ảo.", fires: true },
  ],
  R10: [
    { name: "home_work_no_requirements", jd: "Làm việc tại nhà, không yêu cầu kinh nghiệm.", fires: true },
    { name: "remote_with_requirements", jd: "Làm việc tại nhà 2 ngày/tuần. Yêu cầu 3 năm kinh nghiệm React.", fires: false },
    { name: "no_requirements_without_home_work", jd: "Không yêu cầu bằng cấp.", fires: false },
  ],
  R11: [
    { name: "urgent_and_limited", jd: "Tuyển gấp, số lượng có hạn!", fires: true },
    { name: "normal_deadline", jd: "Thời gian nhận hồ sơ đến hết 30/11.", fires: false },
    { name: "few_places_left", jd: "Chỉ còn 3 suất cuối cùng.", fires: true },
  ],
  R12: [
    { name: "inbox_and_zalo", jd: "Quan tâm inbox hoặc kết bạn Zalo 0901234567.", fires: true },
    { name: "official_apply_button", jd: "Ứng tuyển qua nút Apply trên trang tuyển dụng.", fires: false },
    { name: "ib_inside_a_word", jd: "Kinh nghiệm với IBM Cloud.", fires: false },
  ],
  R13: [
    { name: "gmail_contact", jd: "Gửi CV về hr.tuyendung@gmail.com", fires: true },
    { name: "company_domain_contact", jd: "Gửi CV về careers@fpt.com", fires: false },
    { name: "uppercase_address", jd: "Email: HR@GMAIL.COM", fires: true },
  ],
  R14: [
    {
      name: "it_title_with_client_pricing_duties",
      title: "Thực tập sinh CNTT",
      jd: "Quản lý dữ liệu khách hàng. Tư vấn tính năng và chi phí triển khai. Hướng dẫn khách hàng sử dụng website.",
      fires: true,
    },
    {
      name: "it_support_with_one_client_duty",
      title: "IT Helpdesk",
      jd: "Hướng dẫn khách hàng sử dụng phần mềm, xử lý sự cố mạng và cài đặt máy in.",
      fires: false,
    },
    {
      name: "sales_title_with_the_same_duties",
      title: "Nhân viên tư vấn giải pháp",
      jd: "Quản lý dữ liệu khách hàng. Tư vấn gói dịch vụ, báo giá và chốt hợp đồng.",
      fires: false,
    },
  ],
  R15: [
    { name: "pay_settled_at_interview", jd: "Thu nhập 8-15tr (trao đổi trực tiếp trong buổi phỏng vấn).", fires: true },
    { name: "stated_salary_range", jd: "Lương 12 - 15 triệu, review lương 2 lần/năm.", fires: false },
    { name: "pay_by_project_without_accents", jd: "Thu nhap tuy theo du an.", fires: true },
  ],
};

// A real TopCV posting (2026-11) where the applicant was moved to telesales after joining.
const HIDDEN_SALES_INTERNSHIP = {
  title: "Thực Tập Sinh CNTT (Được Đào Tạo, Fulltime, Có Lương)",
  jdText: `Mô tả công việc
- Xây dựng và quản lý cơ sở dữ liệu khách hàng, dữ liệu mẫu cho website/app.
- Tư vấn tính năng, giao diện UI/UX, cấu trúc và chi phí triển khai.
- Demo, đặc tả website/ phần mềm và kiểm thử hệ thống.
- Triển khai, bàn giao và hướng dẫn khách hàng sử dụng website/app.
- Thực hiện các nhiệm vụ khác theo phân công của quản lý.
Yêu cầu ứng viên
- KHÔNG YÊU CẦU KINH NGHIỆM - ĐƯỢC ĐÀO TẠO TỪ ĐẦU.
Quyền lợi ứng viên
- Thu nhập 8-20tr/ tháng (tùy theo dự án - trao đổi trực tiếp trong buổi phỏng vấn).`,
};

describe("rule set file", () => {
  it("is_valid_and_has_unique_rule_ids", () => {
    expect(RULE_SET.version).toBe("rules.v2");
    expect(RULE_SET.rules).toHaveLength(15);
  });

  it("every_rule_has_test_cases", () => {
    expect(Object.keys(CASES).sort()).toEqual(RULE_SET.rules.map((r) => r.id).sort());
  });

  it("rejects_duplicate_rule_ids", () => {
    const duplicate = { ...RULE_SET, rules: [RULE_SET.rules[0], RULE_SET.rules[0]] };
    expect(ruleSetSchema.safeParse(duplicate).success).toBe(false);
  });
});

describe.each(Object.entries(CASES))("rule %s", (ruleId, cases) => {
  it.each(cases)("$name", ({ jd, title, fires }) => {
    const ids = firedIds(jd, title);
    if (fires) expect(ids).toContain(ruleId);
    else expect(ids).not.toContain(ruleId);
  });
});

describe("evaluateRules", () => {
  it("returns_clear_with_no_hits_for_a_normal_jd", () => {
    const result = evaluateRules({
      title: "Backend Developer",
      jdText: "Phát triển API với Node.js và PostgreSQL. Yêu cầu 2 năm kinh nghiệm. Lương 18 - 25 triệu.",
    });
    expect(result).toEqual({ ruleSetVersion: "rules.v2", hits: [], score: 0, outcome: "clear" });
  });

  it("names_the_hidden_sales_role_in_a_vague_it_internship", () => {
    const result = evaluateRules(HIDDEN_SALES_INTERNSHIP);
    expect(result.hits.map((h) => h.ruleId)).toEqual(["R02", "R14", "R15"]);
    expect(result.outcome).toBe("suspicious");
  });

  it("quotes_the_exact_jd_text_with_accents_as_evidence", () => {
    const result = evaluateRules({ title: "Nhân viên văn phòng", jdText: "Ứng viên cần đóng phí đào tạo trước khi nhận việc." });
    const hit = result.hits.find((h) => h.ruleId === "R01");
    expect(hit?.excerpts[0]).toContain("đóng phí đào tạo");
  });

  it("adds_severity_points_and_fires_each_rule_once", () => {
    const result = evaluateRules({ title: "Nhân viên", jdText: "Tuyển gấp! Tuyển gấp! Liên hệ qua Zalo." });
    expect(result.hits.map((h) => h.ruleId)).toEqual(["R11", "R12"]);
    expect(result.score).toBe(2);
    expect(result.outcome).toBe("inconclusive");
  });

  it("skips_disabled_rules", () => {
    const ruleSet: RuleSet = { version: "test", rules: RULE_SET.rules.map((r) => ({ ...r, enabled: r.id !== "R01" })) };
    const result = evaluateRules({ title: "x", jdText: "Ứng viên đóng phí đào tạo." }, ruleSet);
    expect(result.hits.map((h) => h.ruleId)).not.toContain("R01");
    expect(result.ruleSetVersion).toBe("test");
  });
});

describe("outcomeForScore", () => {
  it.each([
    [0, "clear"],
    [1, "inconclusive"],
    [2, "inconclusive"],
    [3, "suspicious"],
    [9, "suspicious"],
  ])("score_%i_is_%s", (score, outcome) => {
    expect(outcomeForScore(score)).toBe(outcome);
  });
});

describe("excerptAround", () => {
  it("cuts_at_word_boundaries_and_collapses_spacing", () => {
    const text = "Mô tả công việc:\n\nỨng viên   cần đóng phí trước khi bắt đầu làm việc tại công ty chúng tôi";
    const start = text.indexOf("đóng phí");
    const excerpt = excerptAround(text, { start, end: start + "đóng phí".length }, 12);
    expect(excerpt).toBe("viên cần đóng phí trước khi");
  });
});
