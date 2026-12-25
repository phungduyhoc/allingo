# =============================================================================
# Mẫu tệp cấu hình cho Deploy-AllingoFirst.ps1 -ConfigFile <tệp>.psd1 (ADR-0057). Không truyền -ConfigFile thì script hỏi từng mục
# (bí mật nhập ẩn) – cách an toàn hơn.
#
#   TỆP NÀY CHỨA BÍ MẬT (App Password, khoá API). Chép ra thư mục chỉ Administrators đọc được, dùng xong thì XOÁ hoặc chuyển ra
#   khỏi máy chủ. Không gửi qua chat/email, không commit vào git.
#
# Giá trị là chuỗi trong nháy đơn; để '' cho mục tuỳ chọn không dùng. JSON cũng được (cùng tên khoá).
# =============================================================================
@{
    # Tên miền GỐC (chữ thường, không có app./api.). Web nhúng tên miền lúc build → phải đúng từ lần deploy đầu.
    Domain                   = 'allingo.vn'
    # Email quản trị: nhận cảnh báo (watchdog, healthwatch, sao lưu), VAPID, OPS_ALERT_EMAIL
    AdminEmail               = 'ban@example.com'
    # Email đăng ký Let's Encrypt (mặc định = AdminEmail)
    AcmeEmail                = ''
    # Gmail gửi thư (From phải là chính địa chỉ này) + App Password 16 chữ (myaccount.google.com/apppasswords)
    GmailAddress             = 'allingo.noreply@gmail.com'
    GmailAppPassword         = 'abcdabcdabcdabcd'
    # AI: Claude (console.anthropic.com → API keys). Gemini tuỳ chọn.
    AnthropicApiKey          = 'sk-ant-...'
    GoogleGenerativeAiApiKey = ''
    # Azure AI Speech (Azure Portal → Speech service → Keys and Endpoint)
    AzureSpeechKey           = '...'
    AzureSpeechRegion        = 'southeastasia'
    # Sao lưu ngoài máy (Backblaze B2 hoặc Cloudflare R2) – để trống = chỉ sao lưu trên máy (KHÔNG khuyến nghị)
    #   B2: s3:https://s3.<vùng>.backblazeb2.com/<bucket>/restic   ·   R2: s3:https://<account-id>.r2.cloudflarestorage.com/<bucket>/restic
    BackupRepository         = ''
    BackupAccessKeyId        = ''
    BackupSecretAccessKey    = ''
    # B2: vùng (vd us-west-004) · R2: auto
    BackupRegion             = ''
    # wal-g (RPO ≤ 5 phút): s3://<bucket>/walg + endpoint S3 của B2/R2 – để trống = chỉ dump hằng đêm
    WalgS3Prefix             = ''
    BackupEndpoint           = ''
    # GHCR khi package private: tài khoản GitHub + PAT classic chỉ quyền read:packages
    GhcrUser                 = ''
    GhcrToken                = ''
    # Ngôn ngữ giao diện bật (nhúng vào web lúc build) và Google Sign-In (tuỳ chọn – web build trên máy dùng giá trị này)
    UiLocales                = 'vi,en'
    GoogleClientId           = ''
    # CHỈ chạy thử (-TestMode): AI/Speech giả lập + Mailpit thay Gmail. Production: $false
    TestProviders            = $false
}
