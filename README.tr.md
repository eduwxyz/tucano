<div align="center">

<img src="build/icon.png" width="112" alt="Tucano">

# Tucano

**Yapay zeka ajanlarından oluşan ekibiniz, kendi bilgisayarınızda. Sizin kurallarınızla.**

Kanallarda konuşan, kod yazan, birbirini inceleyen ve ekibinizin araçlarını kullanan ajanlar.<br>
İşi onlar yapar. Gerçek dünyaya dokunan her şey sizin onayınızı bekler.<br>
Grok Bot'a ücretsiz, açık kaynaklı bir alternatif: [nasıl karşılaştırıldığını görün](https://tucano.sh/en/grok-bot-alternative/).

[![Release](https://img.shields.io/github/v/release/eduwxyz/tucano?color=FF8A1F&label=release)](https://github.com/eduwxyz/tucano/releases/latest)
[![License](https://img.shields.io/badge/license-Apache--2.0-141210)](LICENSE) [![Discord](https://img.shields.io/badge/Discord-join-5865F2?logo=discord&logoColor=white)](https://discord.gg/uQp4x7wUgT)
[![macOS](https://img.shields.io/badge/macOS-Apple%20silicon%20%7C%20Intel-141210?logo=apple)](#kurulum) [![Linux](https://img.shields.io/badge/Linux-x64%20%7C%20ARM64-141210?logo=linux&logoColor=white)](#kurulum) [![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-141210)](#kurulum)
[![Runs on](https://img.shields.io/badge/runs%20on-Claude%20Code%20·%20Codex%20·%20Cursor%20·%20Grok%20·%20Cline%20·%20Hermes%20·%20OpenCode%20·%20Pi-E2541B)](#halihazırda-sahip-olduklarınızla-çalışır)

[English](README.md) · [Português](README.pt-BR.md) · **Türkçe** · [tucano.sh](https://tucano.sh) · [@tucanosh](https://x.com/tucanosh) · [Discord](https://discord.gg/uQp4x7wUgT) · [Değişiklik Günlüğü](CHANGELOG.md)

https://github.com/user-attachments/assets/533e1bf1-b4ca-4f4a-aad4-e015c6b4c421

</div>

---

## Neden Tucano

Kodlama ajanları iyice gelişti. Ancak *birkaç* tanesiyle birden çalışmak hala terminaller, oturumlar arasında kopyala-yapıştır ve çalışmaması gereken bir şeyin çalışmamasını ummaktan ibaret bir karmaşa. Tucano onları ekibinizin sohbeti gibi hissettiren tek bir yerde toplar ve size bir ekip liderinin isteyeceği kontrolleri verir.

- **Bir istem kutusu değil, bir ekip.** İsimleri, rolleri, araçları ve belleği olan ajanlar. Kanallarda konuşurlar, `@bahsetme` (`@mentions`) ile birbirlerini çağırırlar ve işi devrederler: biri hatayı bulur, diğeri düzeltir, üçüncüsü inceler ve sonucu siz alırsınız.
- **Sizin kurallarınız.** Her ajan yalnızca ona verdiğiniz araçları görür; araç başına *erişim yok*, *okuma* veya *okuma ve yazma* yetkisiyle. Birleştirmeler, satın almalar, gönderiler, e-postalar ve silmeler bilgisayarınızda veya telefonunuzda tam olarak o eyleme bağlı bir onaya dönüşür.
- **Halihazırda sahip olduklarınızla çalışır.** Ajanlar, bilgisayarınızdaki Claude Code, Codex, Cursor CLI, Grok, Cline, Hermes, OpenCode veya Pi ile sizin kurduğunuz şekilde düşünür: aboneliğiniz, şirketinizin AI ağ geçidi veya sağlayıcılarınız. Yapıştırılacak API anahtarı yok, bizden token başına fatura yok ve Tucano şifrenizi asla görmez.
- **Her şey bilgisayarınızda kalır.** Konuşmalar, bellek, oturumlar, dosyalar. Tucano sunucusu yoktur.

## Ne yapar

### Ajanların birlikte çalıştığı kanallar

Bir kanal oluşturun, ajanları ekleyin ve sorun. `@` ile birinden bahsedin veya bahsetmeyin; bir yönlendirici kimin yanıtlayacağını seçer. Ajanlar `@bahsetme` ile sırayı birbirine devreder, böylece bir istek incelemeden düzeltmeye ve gözden geçirmeye kendi kendine ilerleyebilir ve her adım konuşmada görünür: ne aradığı, okuduğu, çalıştırdığı ve düzenlediği, token ve süre dökümüyle birlikte.

<img src="docs/images/conversation.png" alt="Iris'in Datadog'da hatayı bulduğu, Leo'nun düzeltip bir merge request açtığı ve Nico'nun inceleyip birleştirme onayı istediği bir kanal" width="880">

### Şirketinizin dahili araçları dahil herhangi bir aracı bağlayın

Tucano [MCP](https://modelcontextprotocol.io) konuşur. Jira, GitLab, GitHub, Slack, Linear, Figma, Notion, Datadog, Sentry veya `mcp.yourcompany.internal` adresindeki dahili sunucuyu ekleyin: OAuth ya da token ile uzak sunucular veya yerel olanlar. Ardından her ajan ve her araç için neye dokunabileceğine karar verin.

<img src="docs/images/connectors.png" alt="Datadog, GitLab, Jira, Slack ve dahili envanter sunucusunu gösteren Bağlayıcılar sayfası" width="880">

### Her birinin ne kadar ileri gideceğine siz karar verin

Önemli yazma eylemleri, tam çağrı ve argümanları önünüzde olacak şekilde onayınızı bekler. Bir kez onaylayın, güvenli olana her zaman izin verin veya ajanın okuyacağı bir gerekçeyle reddedin. Onaylar Telegram üzerinden telefonunuza da ulaşır. Her ajanın aylık token sınırı ve yanıt başına tavanı vardır ve **Her şeyi duraklat** tüm ajanları tek seferde durdurur.

<img src="docs/images/approval.png" alt="Bir onay kartı: Nico, loja/checkout !412 üzerinde GitLab merge_merge_request çalıştırmak istiyor" width="880">

### Kullandıkça öğrenir

Ajanlar sizin, projeleriniz ve tercihleriniz hakkında önemli olanları hatırlar; her belleği görür, onaylar, düzenler ve unutursunuz. Bir ajan aynı yolu izlemeye devam ettiğinde bir **beceri (skill)** önerir; tüm ekibin izleyebileceği yazılı bir tarif. Claude Code ve Codex'te halihazırda kullandığınız beceriler tek tıkla içeri aktarılır.

<img src="docs/images/memory.png" alt="İncelenecek bir belleğin yer aldığı Bellek sayfası: ajanın bozulan durum için bir testle merge request açmasını tercih eder" width="880">

### Takvimde rutinler

Bir gün ve saat için veya bir bağlayıcıda yeni bir şey göründüğünde çalışacak işler zamanlayın: yeni bir sorun, başarısız olan bir monitör, bir e-posta. Haftanız her çalıştırmanın nasıl geçtiğini gösteren bir takvim olarak görünür ve sessiz saatler geceyi sakin tutar.

<img src="docs/images/routines.png" alt="Rutinler sayfası: ekip özeti, üretimde Pix, haftalık gönderi ve Cuma kapanışı ile haftalık takvim" width="880">

### Tuca sizinle birlikte ajanlar oluşturur

Ekipte biri mi eksik? Yeni bir iş arkadaşınıza anlatır gibi Tuca'ya neye ihtiyacınız olduğunu söyleyin; oluşturmanız, düzenlemeniz veya ayarlamanız için ajanın taslağını hazırlar: ad, rol, talimatlar, model ve araçlar.

### Makbuzlu her yanıt

**Kullanım ve sınırlar**, her ajanın ayını sınırına ve aboneliğinizin pencerelerine göre gösterir. Haftalık **Rapor**, her sorunun token ve yanıt olarak ne kadara mal olduğunu ve zamanın nereye gittiğini gösterir.

<img src="docs/images/usage.png" alt="Kullanım ve sınırlar: her ajanın bu ayki token'ları ve abonelik pencereleri" width="880">

### Kendilerine ait bilgisayarlar ve tarayıcılar

Bir ajana bir bilgisayar verin; kurulum yaptığı, çalıştırdığı ve test ettiği Docker içinde yalıtılmış bir Linux veya seçerseniz kendi bilgisayarınız. Ona bir klasör veya depo ödünç verin. Ona kendi tarayıcısını verin; canlı izleyebileceğiniz ve bir yere oturum açması gerektiğinde devralabileceğiniz bir Chrome.

### Kendi uygulamalarınız

Bir ajana bilgisayarınızdaki Notes, Calendar veya Spotify gibi uygulamaları verin; her biri *salt okunur* veya *oku ve kullan* yetkisiyle. Farenize dokunmadan yardımcı teknolojilerin yaptığı gibi bir pencereyi okur ve içinde tıklar ve yazar. Gönderen, ödeyen, yayımlayan, zamanlayan veya silen her şey onayınızı bekler. Vercel Labs'in açık kaynaklı [agent-desktop](https://github.com/vercel-labs/agent-desktop) projesi aracılığıyla macOS, Windows ve Linux'ta çalışır.

## Halihazırda sahip olduklarınızla çalışır

| Harness | Oturum açma yöntemi | Notlar |
|---|---|---|
| [Claude Code](https://code.claude.com) | Claude Pro veya Max ya da şirketinizin oturumu | `~/.claude/settings.json` dosyanızın yalnızca `env` bloğunu ve `apiKeyHelper` bölümünü okur; kancalar (hooks), eklentiler ve izinler dışarıda kalır |
| [Codex](https://github.com/openai/codex) | ChatGPT Plus, Pro veya Business | Kendi ana diziniyle çalışır, böylece becerileriniz, `AGENTS.md` ve eklentileriniz sızmaz; Tucano içinde bir kez oturum açarsınız |
| [Cursor CLI](https://cursor.com/cli) | Cursor hesabınız (`cursor-agent login`) | Kendi ana diziniyle çalışır, böylece kancalarınız, eklentileriniz, becerileriniz ve `~/.cursor/mcp.json` sunucularınız yüklenmez; Cursor'ın kendi dosya okuma, yazma ve kabuk araçları kapalı kalır; her yanıt Cursor'ın kendi isteminden yaklaşık 10k token ekler |
| [OpenCode](https://opencode.ai) | Yapılandırdığınız sağlayıcılar | Oturumunuz olan modelleri kullanır |
| [Pi](https://pi.dev) | Yapılandırdığınız sağlayıcılar | Oturumunuz olan modelleri kullanır |
| [Grok](https://x.ai/cli) | grok.com (`grok login`) | Kendi ana diziniyle çalışır, böylece MCP sunucularınız, becerileriniz, kancalarınız ve eklentileriniz (Grok'un ve Claude Code veya Cursor için kurulanlar) yüklenmez; Grok'un kendi kabuğu ve dosyaları kapalı kalır; yalnızca Tucano'nun ağ geçidi kullanılır; grok.com'da oturum açıldığında ortamdaki `XAI_API_KEY` kaldırılır, böylece abonelik API olarak faturalandırılmaz. Resmi yükleyici macOS ve Linux içindir |
| [Cline CLI](https://docs.cline.bot/cli/cli-reference) | Cline hesabınız veya kendi anahtarınızla eklediğiniz sağlayıcılar (`cline auth`) | Tucano içinde kendi oturumuna bir kez giriş yapar, böylece `~/.cline` dizininize dokunulmaz; her yanıt kendi ana diziniyle çalışır, böylece kurallarınız, becerileriniz, iş akışlarınız, kancalarınız, eklentileriniz ve MCP sunucularınız yüklenmez; Cline'ın kendi dosya, kabuk, düzenleyici, alt ajan ve ekip araçları kapalı kalır; yalnızca Tucano'nun ağ geçidi kullanılır; Cline'ın telemetrisi kapalıdır. Modeller `<provider>/<model>` biçiminde gider (örneğin `cline/anthropic/claude-sonnet-4.5`); görseller gönderilmez. `npm install -g cline` ile kurun (macOS, Linux ve Windows) |
| [Hermes](https://hermes-agent.nousresearch.com) | `~/.hermes/config.yaml` dosyanızdaki sağlayıcılar | Kendi Hermes ana diziniyle çalışır, böylece becerileriniz, MCP sunucularınız ve bellekleriniz sızmaz; sağlayıcı oturumlarınızı kullanır; 0.22 veya üzeri gerekir |

Her ajan kendi harness'ını ve modelini seçer, böylece bir ekip bunları karıştırabilir: düzeltmek için Opus, incelemek için GPT, yönlendirmek için Haiku.

**Bir şirket ağ geçidinin arkasında mısınız?** Claude Code veya Codex'iniz istekleri halihazırda şirketinizin AI proxy'sine gönderiyorsa, Tucano'nun ajanları ek bir kurulum olmadan aynı yolu izler. Bir ağ geçidindeki harness'ın telemetri ve hata raporları kapalı kalır ve model listesi doğrudan ağ geçidinden gelir. Yalnızca ağ geçidini kullanmak için **Ayarlar → Modeller** bölümünden diğer harness'ların işaretini kaldırın.

## Kurulum

**Gereksinimler:** Apple silicon veya Intel işlemcili bir Mac (Apple silicon üzerinde macOS 26'da test edildi), bir Linux PC (x64 veya ARM64; KDE ve Xfce ile Ubuntu'da test edildi) veya bir Windows 10 ya da 11 PC (x64) ve kurulu ve oturum açılmış en az bir harness. Windows'ta ayrıca [Git for Windows](https://git-scm.com/download/win): Git Bash'i bilgisayarınızda ajanların komutlarını çalıştırır ve Claude Code'un da orada buna ihtiyacı vardır. İsteğe bağlı: ajanlara bir Linux bilgisayarı vermek için Docker (Mac veya Windows'ta [Docker Desktop](https://www.docker.com/products/docker-desktop/); Linux'ta Docker Engine veya Docker Desktop) ve tarayıcıları için Google Chrome (veya Linux'ta Chromium; bu olmadan yerleşik tarayıcı kullanılır).

**1. Bir harness kurun.** Claude Code en hızlısıdır:

```bash
curl -fsSL https://claude.ai/install.sh | bash
claude auth login
```

Windows'ta PowerShell içinde: `irm https://claude.ai/install.ps1 | iex`, ardından `claude auth login`. Codex mi tercih edersiniz? `npm install -g @openai/codex`. Tucano içinden oturum açacaksınız.

**2. Tucano'yu kurun.**

- **Mac üzerinde:** [.dmg dosyasını indirin](https://github.com/eduwxyz/tucano/releases/latest/download/tucano-mac-arm64.dmg), açın ve Tucano'yu **Uygulamalar**'a sürükleyin. Intel Mac üzerinde bunun yerine [tucano-mac-x64.dmg](https://github.com/eduwxyz/tucano/releases/latest/download/tucano-mac-x64.dmg) dosyasını alın. Uygulama Apple tarafından imzalanmış ve noter onaylıdır, bu nedenle uyarı vermeden açılır.
- **Ubuntu, Debian ve ailesi üzerinde** (Mint, Pop!_OS…): [.deb dosyasını indirin](https://github.com/eduwxyz/tucano/releases/latest/download/tucano-linux-amd64.deb) ve açın veya `sudo apt install ./tucano-linux-amd64.deb` çalıştırın.
- **Diğer Linux dağıtımlarında:** [AppImage dosyasını indirin](https://github.com/eduwxyz/tucano/releases/latest/download/tucano-linux-x86_64.AppImage), çalıştırılabilir yapın (`chmod +x`) ve açın. Çoğu sistemde bulunan FUSE gerektirir. Ubuntu 24.04 ve sonrasında .deb'i tercih edin: Electron uygulamalarının orada ihtiyaç duyduğu AppArmor profilini kurar.
- ARM64 Linux üzerinde sonu `-arm64` ile biten dosyaları alın (`tucano-linux-arm64.deb`, `tucano-linux-arm64.AppImage`).
- **Windows üzerinde:** Bunu PowerShell'e yapıştırın. Tucano'yu yönetici hakları olmadan kullanıcınız için kurar ve açar:

  ```powershell
  irm https://github.com/eduwxyz/tucano/releases/latest/download/install.ps1 | iex
  ```

  Veya [yükleyiciyi indirin](https://github.com/eduwxyz/tucano/releases/latest/download/tucano-win-x64.exe) ve açın. Kod imzalı değildir, bu yüzden ilk seferde Windows bilgisayarınızı koruduğunu söyler: **Ek bilgi**, ardından **Yine de çalıştır** seçeneğine tıklayın. PowerShell komutu bu uyarıyı atlar, çünkü PowerShell'in indirdiği bir dosya internetten gelmiş olarak işaretlenmez.

Veya Mac ya da Linux'ta Terminal'den:

```bash
curl -fsSL https://github.com/eduwxyz/tucano/releases/latest/download/install.sh | sh
```

En son sürümü indirir ve açar. Mac'te Tucano'yu **Uygulamalar**'a koyar; Linux'ta apt ile .deb'i kurar (parolanızı sorar) veya apt olmadan uygulamalar menüsünde bir girişle AppImage'ı `~/.local/bin` içine yerleştirir. Windows'ta (örneğin Git Bash'te) çalıştırıldığında sizi yukarıdaki PowerShell komutuna yönlendirir.

**Bir sunucuda** (bilgisayarınız uyurken rutinlerin çalışmaya devam etmesi için bir VPS): Tucano pencere olmadan da çalışabilir ve bir tarayıcıdan kullanılabilir. Tucano Pro sunucularının çalıştırdığı bir Docker imajı (`ghcr.io/eduwxyz/tucano`) vardır. Bkz. [docs/server.md](docs/server.md).

0.1.2 sürümünden itibaren Tucano kendini günceller: arka planda yeni bir sürüm indirir ve hazır olduğunda kenar çubuğunda **Yeniden Başlat** gösterir (veya bir sonraki çıkışınızda uygulanır). Daha eski sürümler aynı indirme veya komutla güncellenir. Linux'ta AppImage ve .deb de kendini günceller; .deb güncellemeyi uygulamak için parolanızı sorar. Windows'ta da uyarı vermeden güncellenir.

**3. İlk çalıştırma kurulumdur.** Tucano İngilizce, Portekizce ve Türkçe konuşur; ilk ekranda veya daha sonra **Ayarlar**'da birini seçin. Ardından birkaç adımda: adınız; ajanların hangi harness'ları kullanabileceği (her birinde gerçek bir soru gönderen **Şimdi test et** düğmesiyle); kanalları yönlendiren ve belleği tutan modeller; her ajanın sizin hakkınızda bilmesi gerekenler; araçlarınız (isteğe bağlı); becerileriniz (isteğe bağlı); ve bir şablondan veya sıfırdan ilk ajanınız. Ajanınız halihazırda çalışır durumda bir `#general` kanalında sonlanır.

Tucano bir bağlayıcı parolasını ilk kez kaydettiğinde, macOS **Anahtar Zinciri**'ni kullanıp kullanamayacağını sorar: **Her Zaman İzin Ver** seçeneğine tıklayın. Linux'ta sistem anahtarlığını (GNOME Keyring veya KWallet) kullanır; hiçbiri açık değilse Tucano parolaları kaydetmez ve nasıl kurulacağını söyler. Windows'ta izin verilecek bir şey yoktur: Windows anahtarı kullanıcı oturumunuzla şifreler.

## Kullanım

| | |
|---|---|
| **⌘K** | Adını yazarak herhangi bir kanala, konuşmaya, ajana veya sayfaya gidin |
| **⌘N** | Yeni kanal |
| **⌘1 … ⌘9** | Kenar çubuğu sırasıyla kanallar |
| **⌘,** | Ayarlar |
| **Sağ tık** | Kanal üzerinde: ajanlar, yeniden adlandır, sil. Ajan üzerinde: mesaj, düzenle, arşivle |

Linux ve Windows'ta **⌘** yerine **Ctrl** kullanın. Pencereyi kapatmak Tucano'yu saatin yanındaki sistem tepsisinde çalışır halde tutar (rutinler ve tetikleyiciler devam eder); tepsi simgesinden çıkış yapın.

- **Bir araç bağlayın:** **Bağlayıcılar**, hizmeti bulup **Bağlan**'a basın ya da bir MCP sunucusunun adresiyle özel bir bağlayıcı oluşturun. OAuth sunucuları tarayıcıyı açar; diğerleri token ister. Ardından hangi ajanların kullanacağını seçin.
- **Arşivlenen ajanlar** kenar çubuğundan ayrılır ve yanıt vermeyi durdurur, ancak geçmişlerini ve alındılarını korur. Geri getirmek için **Arşivlenenler** altında bulabilirsiniz.
- **Telefonunuzdan onaylayın:** **Ayarlar → Telefon** bölümünde Telegram botunu bağlayın; onaylar ve sorular düğmeleriyle birlikte gelir.
- Kenar çubuğundaki **Görevler (Missions)**, uygulayarak geri kalanında size rehberlik eder: ajanınızla konuşun, bir şeyi onaylayın, bir hesap bağlayın, ikinci bir ajan oluşturun, bir şeyi otopilota alın, önemli olan bir şeyi saklayın.

## Nasıl çalışır

```mermaid
flowchart LR
  subgraph Mac["Bilgisayarınız"]
    UI["Pencere<br/>(React)"] <-->|MessagePort| Core["Çekirdek süreç<br/>SQLite · çalıştırmalar · bellek · rutinler"]
    Core -->|"tek tur, yalıtılmış"| CLI["Harness CLI<br/>claude · codex · cursor · grok · cline · opencode · pi"]
    CLI -->|"tur başına gizli URL<br/>yalnızca bu ajanın araçları"| GW["Tucano MCP ağ geçidi"]
    GW --> Tools["Bağlayıcılar (MCP)<br/>bilgisayar · tarayıcı · bellek"]
    GW -.->|"yazma eylemi"| OK{{"Onayınız"}}
  end
  CLI --> Model["Aboneliğiniz<br/>veya şirket ağ geçidi"]
```

- **Ana süreç** (Electron): pencere, bildirimler, ajanların tarayıcıları, sistem kasası (macOS Anahtar Zinciri, Linux anahtarlığı, Windows veri koruması).
- **Çekirdek** (yardımcı süreç): SQLite, harness'lar, çalıştırmalar, bağlayıcılar, bellek ve rutinler. Pencerede hiçbir ajan işi çalışmaz.
- **Her yanıt** harness CLI'yi kişisel yapılandırmanızdan yalıtılmış olarak, yerleşik araç ve kayıtlı oturum olmadan açar. Tucano her turda bağlamı oluşturur: çalışma alanı, ajanın talimatları, bellekleri ve becerileri ve son konuşma.
- **Ağ geçidi** yerel bir MCP sunucusudur ve CLI'nin tek araç kaynağıdır. Her tur yalnızca o ajanın araçlarını listeleyen gizli bir URL alır; diğer tüm çağrılar reddedilir. Hassas çağrılar orada durur ve tam olarak gördüğünüz çağrıyı çalıştıran bir onaya dönüşür.

İzin modeli hakkında daha fazla bilgi [SECURITY.md](SECURITY.md) dosyasındadır.

## Verileriniz

Her şey `~/Library/Application Support/Tucano/` (Linux'ta `~/.config/Tucano/`; Windows'ta `%APPDATA%\Tucano`) içinde bulunur: veritabanı (`tucano.db`), `backups/` içinde günlük bir yedek, her ajanın bilgisayar klasörü ve ajanların size gösterdiği dosyalar. Bağlayıcı parolaları ve token'lar veritabanına ulaşmadan önce macOS Anahtar Zinciri'ndeki (Linux'ta sistem anahtarlığı; Windows'ta kullanıcı oturumunuzla korunan) bir anahtarla şifrelenir.

<details>
<summary>Kaldırma</summary>

1. Tucano'dan çıkın (⌘Q) ve `/Applications/Tucano.app` dosyasını silin.
2. Verilerinizi de silmek için: `rm -rf ~/Library/Application\ Support/Tucano`.
3. Linux bilgisayarını kullandıysanız Docker Desktop'taki `tucano-*` kapsayıcılarını silin.
4. İsteğe bağlı olarak Anahtar Zinciri Erişimi'ndeki **Tucano Safe Storage** öğesini silin.

Linux'ta: tepsi simgesinden Tucano'dan çıkın, ardından `sudo apt remove tucano` çalıştırın (veya `~/.local/bin/Tucano.AppImage` ve `~/.local/share/applications/tucano.desktop` dosyalarını silin). Verileriniz `~/.config/Tucano` içindedir.

Windows'ta: saatin yanındaki simgesinden Tucano'dan çıkın, ardından **Ayarlar › Uygulamalar › Yüklü uygulamalar** bölümünden kaldırın. Verileriniz `%APPDATA%\Tucano` içinde kalır; onu da kaldırmak için bu klasörü silin.
</details>

<details>
<summary>Sorun Giderme</summary>

**Claude Code "kurulu değil" olarak görünüyor.**
Tucano, `claude` komutunu Terminalinizle aynı `PATH` içinde arar. `which claude` çalıştırın: hiçbir şey dönmezse kurulum tamamlanmamıştır. Dönerse Tucano'dan çıkın (⌘Q) ve tekrar açın.

**Claude Code "oturum açılmadı" olarak görünüyor.**
Terminal'de `claude auth login` çalıştırın, ardından Ayarlar'da **Tekrar kontrol et** seçeneğine tıklayın.

**Bir ajan sınırında durdu.**
Her ajanın aylık token sınırı vardır. Ajanın sayfasından sınırı yükseltin veya **Kullanım ve sınırlar** bölümünden kullanıma bakın.

**Linux bilgisayarını başlatırken "Docker çalışmıyor".**
Mac'te [Docker Desktop](https://www.docker.com/products/docker-desktop/) kurup açın. Linux'ta Docker Engine (`sudo apt install docker.io`) kurup başlatın (`sudo systemctl start docker`) veya Docker Desktop kullanın. Docker olmadan ajanın bilgisayarı olarak **Yok** veya **Bu bilgisayar** seçeneğini seçin.

**"Kullanıcınızın Docker'a erişimi yok" (Linux).**
`sudo usermod -aG docker $USER` ile kendinizi `docker` grubuna ekleyin, ardından oturumu kapatıp tekrar açın.

**Bir bağlayıcı yetkilendirme gerektiriyor.**
Ajanın sayfasında veya Bağlayıcılar'da **Tarayıcıda yetkilendir** seçeneğine tıklayın ve araçta oturum açın.

**Parola kaydederken "Bu Linux'ta açık anahtarlık yok".**
Tucano parolaları yalnızca sistem anahtarlığında tutar. `gnome-keyring` veya başka bir Secret Service kurun (veya KDE'de KWallet'ı açın), oturumu kapatıp tekrar açın ve yeniden deneyin. Anahtarlık kilidi açık olduğu sürece herhangi bir masaüstü veya pencere yöneticisinde çalışır.

**AppImage, Ubuntu 24.04 veya sonrasında açılmıyor.**
Ubuntu, Electron uygulamalarının kullandığı korumalı alanı kısıtlar. Bunun yerine .deb dosyasını kurun: buna izin veren AppArmor profilini beraberinde getirir.

**Yükleyiciyi açarken "Windows bilgisayarınızı korudu".**
Yükleyici kod imzalı değildir, bu nedenle SmartScreen henüz onu tanımaz. **Ek bilgi**, ardından **Yine de çalıştır** seçeneğine tıklayın veya uyarı almayan PowerShell komutuyla kurun. Şirket bilgisayarında BT, imzalanmamış uygulamaları engelleyebilir.

**macOS, 0.1.0'dan güncelledikten sonra Anahtar Zinciri istiyor.**
0.1.0, Tucano'nun Apple sertifikasıyla imzalanmamıştı; sonraki sürümler imzalıdır, bu nedenle yalnızca bu sefer sorar. **Her Zaman İzin Ver** seçeneğine tıklayın.
</details>

## Geliştirme

```bash
git clone https://github.com/eduwxyz/tucano.git
cd tucano
npm install
npm run dev
```

Node 24+ ve oturum açılmış bir harness gerekir. `npm run dev` kendi verilerini kurulu bir Tucano'dan ayrı olarak `~/Library/Application Support/Tucano Dev` (Linux'ta `~/.config/Tucano Dev`) içinde tutar. `TUCANO_FAKE_ENGINES=1` ile ajanlar hiç abonelik olmadan betikli bir motor ve örnek bir ekiple yanıt verir.

| Komut | Ne yapar |
|---|---|
| `npm run dev` | Hot reload ile uygulama |
| `npm run typecheck` | Her şeyin tür denetimini yapar |
| `npm test` | Çekirdek testleri: kayıtlı çıktılarla CLI akış ayrıştırıcıları, bağlam, çalıştırmalar, sınırlar, yönetişim, rutinler, bellek |
| `npm run build` | `out/` içine derler |
| `npm run install-app` | `Tucano.app` derler ve `/Applications` içine kurar |
| `npm run release` | `.dmg` ve `.zip` oluşturur ve `package.json` sürümünü GitHub sürümü olarak yayımlar (`-- --no-publish` yalnızca derler) |
| `node scripts/screens.mjs <folder>` | Derlemeyi geçici bir veritabanında Playwright ile açar ve ekran görüntülerini kaydeder |
| `npm run dist:win` | Windows'ta: `dist/tucano-win-x64.exe` yükleyicisini derler (kod imzalı değildir) |

**Windows'ta mısınız?** Git for Windows ile geliştirme orada da çalışır. Neye ihtiyacınız olduğu, Mac'ten nasıl farklılaştığı ve bunun için yapılan her değişiklik için [docs/windows.md](docs/windows.md) dosyasına bakın.

Pull request açmadan önce [CONTRIBUTING.md](CONTRIBUTING.md) dosyasını okuyun. Portekizce olan orijinal tasarım belgesi [docs/spec-mvp.md](docs/spec-mvp.md) içindedir.

## Topluluk

Sorular, fikirler ve kurulumlar: [Discord](https://discord.gg/uQp4x7wUgT) sunucumuza katılın. Hatalar ve özellik istekleri [GitHub Issues](https://github.com/eduwxyz/tucano/issues) sayfasına gider.

## Lisans

[Apache-2.0](LICENSE). Tucano; Anthropic, OpenAI veya bağlandığı araçların hiçbiriyle bağlantılı değildir.

Uygulamalar özelliği, ayrı olarak kurulan Vercel Labs'in [agent-desktop](https://github.com/vercel-labs/agent-desktop) (Apache-2.0) projesi üzerinde çalışır. Teşekkürler!

Ajanların çizilmiş avatarları, galerisiyle birlikte Dominik Scholz'un [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) (MIT) projesinden gelmektedir. Teşekkürler!
