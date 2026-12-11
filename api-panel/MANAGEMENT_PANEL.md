# Özel yönetim paneli

`management-server.mjs` telefon/PC uyumlu, ayrı panel şifresiyle giriş yapılan salt okunur yönetim önizlemesidir. Mail şifresi istemez. Satış, satın alma ve gönderim kapalıdır; bu serviste bunları açan veya mail alan bir uç yoktur. Eski maillerin yalnızca kilit toplamları okunur; içerikleri açılmaz. Diğer test panellerinin yazma API’leri bu sunucuda sunulmaz.

## Yerel hazırlık

Güvenli ilk şifre belirleme: `node management-setup.mjs` geçici loopback ekranı açar. Kullanıcı şifreyi iki kez kendisi girer; kayıt `%LOCALAPPDATA%/RAEngineeringAI/private-mail/management-credential.json` içine mevcut kullanıcı ACL’i altında, yalnızca scrypt salt/hash olarak yazılır. Dosya varsa üzerine yazılmaz. İşlem 20 dakikalık gizli oturum ve Origin kontrolü ister. Bu bir şifre sıfırlama aracı değildir. Ardından RA_MANAGEMENT_CREDENTIAL_FILE bu dosyanın yoluna ayarlanarak panel başlatılır. Kurulum servisi dışarıya yayın yapmaz.

Panel `127.0.0.1:4850` üzerinde çalışır; varsayılan olarak uzaktan erişilemez. `RA_MANAGEMENT_CREDENTIAL_FILE` mevcut Windows kullanıcısına özel, repo dışındaki bir JSON dosyasını göstermelidir. Dosya yalnızca `passwordRecord` fonksiyonunun ürettiği rastgele salt ve scrypt hash içerir. Panel şifresi 16–200 karakterdir; mail şifresi tekrar kullanılmamalıdır. Şifre komut satırı argümanına, kaynağa veya public repoya yazılmamalıdır. Güvenli kullanıcı şifre belirleme adımı ve kurulum kaydı işletime geçmeden tamamlanmalıdır. Sunucu başlatma: `node management-server.mjs`. Mevcut özel SQLite salt okunur açılır; kaynak yoksa veri uydurulmaz.

Oturum HttpOnly/SameSite=Strict cookie kullanır; hareketsizlikte 30 dakika, mutlak 8 saat sınırı vardır. Çıkış sunucu oturumunu siler. Beş hatalı girişten sonra 15 dakika genel giriş beklemesi vardır. Bu tek yönetici önizlemesidir; çok kullanıcı/MFA ve ağ seviyesinde saldırı önleme henüz yoktur. Ekran arka plana gidince özel DOM temizlenir; veriler localStorage/service worker/cache içinde tutulmaz. Tarayıcı bu sunucunun dışında kendi parola yöneticisini kullanabilir.

## Telefon ve başka bilgisayardan erişim

Kalıcı uzaktan erişim henüz kurulmadı. `RA_MANAGEMENT_ORIGIN` yalnızca tam `https://panel-adresi` origin kabul eder. TLS’yi sonlandıran güvenilir vekil aynı makinede bulunmalı, backend yalnızca loopback’te kalmalı, Host korunmalı ve X-Forwarded-Proto dış istemciden temizlenip vekilce https olarak yazılmalıdır. Backend portu internete açılmamalıdır. Uygulama origin/host eşleşmesini, güvenli vekil başlığını ve değişiklik isteklerinin Origin’ini denetler; HTTPS modunda Secure cookie/HSTS kullanır. Uzak proxy kurulumu ve gerçek cihaz TLS kabul testi henüz yapılmadı.

Mevcut cPanel’de Node çalışma desteği doğrulanmadığından buraya yükleme planlanmamalıdır. Mevcut PC’de özel ağ/HTTPS veya ayrı Node destekli kalıcı sunucu seçilebilir; dış erişim, alan adı, erişim politikası ve varsa ücret kullanıcıyla kararlaştırılmadan kurulmaz. Bu pakette satın alma, tünel açma, DNS değişikliği veya yayın yoktur. Barındırma hizmeti seçerken güncel koşullar ayrıca kontrol edilmelidir.

## Kalan kabul

Gerçek panel şifresinin güvenli belirlenmesi; telefon ve ikinci PC’den seçilen güvenli ağda giriş/çıkış/oturum sonu; düzenli yedek, rol/MFA ihtiyacı, sürekli servis ve alarm; yeni mail ve gerçek maliyet kabulü; iki ajanın birlikte kullanıcı kabulü. Panelin erişime açılması ile ajanların devreye alınması ayrı kararlardır. Buradaki hazırlık hiçbirini otomatik onaylamaz.
