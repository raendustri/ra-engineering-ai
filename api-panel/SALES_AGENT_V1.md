# RA Satış Ajanı V1

Bu sürüm sentetik test içindir. Kural tabanlı sınıflandırıcı kullanır; harici AI çağrısı veya ücreti yoktur. Ana panelin satış kuyruğu sentetik verilerle çalışır; gerçek mail başlıkları için ayrı, yerel özel kuyruk vardır. Ayrı bir yerel araç gerçek hesaba salt okunur IMAP giriş testi ve son üç mailin başlık bilgilerini görüntüleme sağlar; gönderim uygulanmamıştır. Canlı ChatGPT Sites uygulamasının kaynakları bu repoda bulunmadığından o uygulama değiştirilmez.

## Yerel kullanım

Node >=22.16 gerekir. İlk kurulumda `npm ci` çalıştırılır; IMAP pilotu sabit sürümlü ImapFlow bağımlılığı kullanır. Mevcut panelin DASHBOARD_PASSWORD ayarıyla `server.mjs` başlatılır. Varsayılan adres `http://127.0.0.1:4848/operations`; girişten sonra Satış ajanı bağlantısı `/sales` ekranını açar. `node --test` tüm testleri çalıştırır.

Üç sabit örnek: fiyat talebi (rfq), ek içeren belirsiz talep (review), bilgilendirme (other). HTTP alımı yalnızca örnek kimliği kabul eder; dışarıdan müşteri mail içeriği kabul etmez. Teklif ve belirsiz talepler taslak/onay kaydı oluşturur. Diğer mailler yalnızca kayıt edilir. Müşteri, sipariş, maliyet veya stok kayıtları otomatik oluşturulmaz/değiştirilmez.

SQLite tabloları aynı operasyon veritabanına eklenir. Message-ID ve içerik özeti benzersizdir; kayıt, taslak ve denetim kaydı aynı işlem içinde yazılır. Tekrarlanan alım yeni işlem üretmez. Ekler yalnızca ad, tür ve boyut metadata’sıdır; dosya içeriği alınmaz veya açılmaz. Liste ekranı son 250 kayıt / 500 denetim olayını gösterir.

Onay/reddet kararı açıklama gerektirir, yalnızca bekleyen taslakta bir kez uygulanır ve denetime kaydedilir. `approved` yalnızca taslak değerlendirme durumudur; gönderim yetkisi veya gönderildi anlamına gelmez. Tüm kararlar mevcut ortak panel yöneticisi kimliğiyle kaydedilir; kişi bazlı kullanıcı/rol yönetimi henüz yoktur. Bekleyen taslaklar düzenlenebilir. Her düzenleme sürümü artırır ve denetime kaydedilir; karar için güncel sürüm zorunludur. Eski bir ekrandan onaylama veya düzenleme 409 ile engellenir. Değerlendirilen taslak değiştirilemez. Gerçek teklif fiyatlandırması bu sürümün kapsamı dışındadır.

## Barındırma ve sonraki kapılar

Mevcut PC test için uygundur; PC kapanırsa servis durur. İnternete açılmadan önce HTTPS, kalıcı özel disk, yedekleme, ayrı kullanıcı yetkileri ve servis yönetimi gerekir. .env ve .data dizinleri Git dışında tutulur; veritabanı dışarıya servis edilmez. Gerçek müşteri verisi test örneklerine veya public repoya eklenmemelidir.

Turhost cPanel’de görülen PHP Cron, bu sürekli çalışan Node sunucusunu çalıştırabildiğini kanıtlamaz. Node/SSH desteği sağlayıcı tarafından doğrulanmalı; destek yoksa Node ve kalıcı disk sunan ayrı sunucu değerlendirilmelidir. Herhangi bir satın alma yapılmamıştır.

Planlanan IMAP raendustri.com:993 TLS ve SMTP raendustri.com:465 TLS, info@raendustri.com hesabı için 10 Aralık 2026, 12:13 (İstanbul) tarihinde yalnızca TLS bağlantısı test edildi: iki portta da sertifika doğrulamasıyla TLSv1.3 başarılı. Bu sonuç kullanıcı adı/şifre, IMAP/SMTP protokol işleyişi veya posta erişiminin doğrulandığı anlamına gelmez. Gerçek alım aşamasında şifre güvenli biçimde yerelde girilmeli, TLS sertifikası doğrulanmalı, UIDVALIDITY/UID ile tekrar alım, bağlantı hataları ve ek güvenliği ayrıca geliştirilmelidir. Gerçek gönderim açık kullanıcı onayı gerektirir ve bu sürümde gönderim yolu yoktur. CNC programı üretimi veya çalıştırılması yoktur.

## Ekran ve bağlantı kontrolü

Giriş yapılmadan iş alanı gizlenir. Oturum açma, yenileme, çıkış, Türkçe durumlar, özet sayaçlar, boş liste açıklamaları ve işlem sırasında düğme kilidi bulunur. Tarayıcıda örnek talep, tekrar alım, taslak düzenleme/kaydetme, kaydetmeden onay engeli, onay, red ve çıkış kontrol edildi; 390 piksel genişlikte yatay taşma görülmedi.

`node mail-tls-check.mjs` yalnızca sabit raendustri.com:993 ve :465 adreslerinde TLS el sıkışmasını test eder. TLS sertifikası doğrulaması kapatılamaz; şifre almaz, kimlik doğrulama, posta komutu veya mail gönderimi yapmaz. Sekiz saniye zaman aşımı vardır. Bu kontrol internet yayını veya sürekli posta izleyicisi başlatmaz.

Salt okunur IMAP pilotu gerçek hesapta kullanıcı tarafından girilen şifreyle doğrulandı. Posta içerikleri, başlık örnekleri, hesap şifresi ve gelen kutusu sayıları bu depoda tutulmaz. SMTP kimlik doğrulaması ve gönderimi test edilmedi.

## Güvenli yerel IMAP pilotu

`cd api-panel` ardından `npm ci` ve `npm run mail:test` (veya `node mail-login-local.mjs`) çalıştırılır. Araç rastgele bir portta yalnızca 127.0.0.1 adresine bağlanır, terminalde oturuma özel giriş URL’si gösterir. URL başka kişilerle paylaşılmaz. `.env` veya panel şifresi gerekmez. Giriş sayfasındaki parola alanını kullanıcı kendisi doldurur.

Yerel yardımcı 20 dakika içinde kapanır; test bitince süreç de durdurulmalıdır. HttpOnly/SameSite oturum çerezi, Host ve Origin kontrolü, istek boyutu sınırı ve en fazla beş giriş denemesi bulunur. Şifre dosyaya, veritabanına veya günlüğe yazılmaz. Bağlantı sonunda uygulamanın parola referansları ve istek tamponları temizlenir; JavaScript belleğinin fiziksel olarak sıfırlanması garanti edilmez. IMAP kitaplığı günlükleri kapalıdır.

Sabit raendustri.com:993 adresine sertifika doğrulamalı TLS ile bağlanılır. INBOX yalnızca EXAMINE/salt okunur açılır. Son en fazla üç mail için UID, envelope, boyut ve sunucuya geliş tarihi istenir. Gövde, ek dosya, işaret değiştirme, taşıma, silme, EXPUNGE veya SMTP kodu yoktur. CLOSE komutu da kullanılmaz. Başlık tarihi okunabiliyorsa kullanılır; yoksa sunucuya geliş tarihi farklı etiketle gösterilir; ikisi de geçersizse tarih uydurulmaz.

Başlık önizlemesi yalnızca yerel tarayıcı yanıtına verilir. Sunucudaki son durum yalnızca sayısal özet içerir; başlıklar, gönderenler veya parolalar tutulmaz. `mail:test` pilotu SQLite satış kuyruğuna gerçek mail aktarmaz ve sürekli izleme yapmaz. `mail:import` aşağıda açıklanan ayrı özel kuyruğu kullanır. Her yeni posta oturumu güvenli giriş gerektirir; şifre kalıcı tutulmaz.

ImapFlow referansı: https://imapflow.com/docs/api/imapflow-client/ (readOnly, envelope ve internalDate).

## Gerçek mail başlıklarının özel satış kuyruğu

`npm run mail:import` yalnızca yerel bilgisayarda oturuma özel giriş ve kuyruk ekranını başlatır. Varsayılan veritabanı Windows kullanıcı profilinde `%LOCALAPPDATA%/RAEngineeringAI/private-mail/mail.sqlite` konumundadır; repo veya web dosyaları arasında değildir. Dizin Windows ACL’i mevcut kullanıcının erişimiyle sınırlandırılır; bu işlem başarısız olursa hizmet başlamaz. Veritabanı uygulama düzeyinde şifrelenmez. İşletim sistemi yöneticisi erişimine karşı koruma iddia edilmez. Mail şifresi veritabanına yazılmaz.

INBOX, doğrulanan TLS ile salt okunur açılır. Yalnızca envelope/başlık, Message-ID, UID, boyut ve tarih alınır. Gövde/ek içeriği, SMTP gönderimi, silme, taşıma veya flag değişikliği yoktur. Bu aşama başlıklara göre inceleme kuyruğu oluşturur; kesin RFQ, müşteri/sipariş oluşturma veya otomatik yanıt hazırlama yapmaz. Fiyat/teklif kelimeleri içeren başlıklar yalnızca fiyat talebi adayıdır. Her mail insan incelemesi bekler.

Alım başındaki UIDNEXT−1 üst sınırı sabitlenir; UID bazlı 200’lük aralıklarla en fazla 20 grup işlenir. Her tam grup için mail kaydı, IMAP kimlik eşlemesi, denetim kaydı ve checkpoint aynı SQLite transaction içinde yazılır. Bağlantı yarıda kesilirse tamamlanmamış grubun checkpoint’i ilerlemez. Yeniden girişte kaldığı yerden sürer. UID boşlukları güvenle geçilir; başlangıç üst sınıra ulaştıysa ters UID aralığıyla eski mail getirilmez. Devam eden büyük aktarım ekranda belirtilir.

Hesap + klasör + UIDVALIDITY + UID benzersizdir. Message-ID mevcutsa gönderen, başlık, başlık tarihi ve boyutla birlikte özetlenir; sunucu UIDVALIDITY değiştirse bile aynı mail ikinci kuyruk kaydı oluşturmaz. Aynı Message-ID farklı metadata ile gelirse ayrı mail korunur. Message-ID olmayan mailler aynı UID kimliğiyle tekrar alınmaz; UIDVALIDITY sıfırlanmasında farklı mailleri yanlışlıkla birleştirmemek için otomatik içerik eşleştirmesi yapılmaz. Bu özel durum için gövde özeti veya insan kontrolü ileride gereklidir.

Başarılı tamamlanmış aktarımın aynı oturumda ikinci kontrolü yapılır ve yeni kayıt sayısının sıfır olduğu doğrulanır. Kuyruk 100 kayıtlık sayfalarla görüntülenir. Dosyanın kendisini döndüren HTTP yolu yoktur; özel kuyruk ana panelin veya canlı sitenin API’sine eklenmez. Geçici hizmet 20 dakika sonra kapanır; kayıtlar özel konumda kalır. Kullanıcı güvenli girişinden sonra gerçek aktarım tamamlandı. Kalıcı veritabanı yeniden açılarak ve aynı gerçek IMAP kimlikleri yerelde yeniden işlenerek yeni kuyruk kaydı oluşmadığı doğrulandı; veritabanı bütünlük kontrolü başarılı. Bu son kontrol, şifreyle yeni bir canlı posta oturumu açmadan yerel tekrar işleme kontrolüdür. Özel kuyruk sayfalaması tarayıcıda doğrulandı. Mail örnekleri veya hesap sayıları bu belgeye eklenmez. Türkçe/ASCII büyük harfli fiyat talebi başlıkları normalize edilir; mevcut inceleme bekleyen sınıflandırmalar yeni mail kaydı oluşturmadan, denetim olayıyla güncellenebilir.

## Özel talep incelemesi ve yanıt onayı

`npm run mail:review` geçici, yerel özel talep ekranını başlatır. Başlık incelemesi özel veritabanındaki private_reviews tablosunda satış adayı / satış dışı / belirsiz kategorileri ve gerekçeyle tutulur. Aynı müşterinin ilgili mesajları private_cases altında tek talebe bağlanabilir; bir mail iki talebe bağlanamaz. Başlık incelemesi kesin fiyat talebi doğrulaması değildir.

Güvenli kullanıcı girişinden sonra yalnızca satış adayı olarak seçilen ve henüz tam metni bulunmayan en fazla 30 mailin gövde yapısı okunur. Hesap/INBOX/UIDVALIDITY/UID ve varsa Message-ID doğrulanır. Inline text/plain tercih edilir; yoksa text/html metne dönüştürülür. Script/style/head bölümleri çıkarılır; HTML tarayıcıda çalıştırılmaz, uzak resim/link yüklenmez. Tek bölüm UID ile PEEK üzerinden, en fazla 64 KB alınır. Ekler ve eklenmiş message/rfc822 parçaları indirilmez; yalnızca ek ad/tür/boyut metadata’sı tutulur. Eksik veya büyük gövde tam okunmuş sayılmaz ve taslak onaya hazırlanamaz. Mesajın iş talimatı içeren metni veri olarak değerlendirilir; araç veya komut olarak çalıştırılmaz.

Tam metinler yalnızca repo dışındaki özel SQLite içinde saklanır. Gövde okunması hazır yanıt anlamına gelmez: kişi tarafından içerik, güncel talep durumu ve ek inceleme ihtiyacı değerlendirilmelidir. Talebin tüm mesajlarının metni eksiksiz alınmadan saveDraft engellenir. Taslak konu/metin ve inceleme notu ile pending_approval durumuna alınır; sürüm kontrolü eski metne kararı engeller. Onay/red açıklama gerektirir, denetime kaydedilir ve gönderim yapmaz. Gövde sonradan değişirse mevcut taslağın onay durumu geçersizleşir ve yeniden inceleme gerekir. Hiçbir SMTP veya gönderim uç noktası yoktur. Fiyat, stok, termin, ödeme vadesi veya ek incelenmiş olduğu uydurulmamalıdır.

Seçilen adayların gövdeleri kullanıcı güvenli girişinden sonra alındı ve incelendi. Başlık/özel karar veya gövde örnekleri depoya eklenmeden, talep sonucu ve ilgili yanıtlar yalnızca özel veritabanına kaydedildi. Gerçek maillerin başlıkları, kimlikleri, alıcıları, gövdeleri ve özel inceleme kararları bu depoya eklenmez.

Talep içerik incelemesi confirmed_rfq / negotiation / accepted / lost / needs_attachment / non_sales / uncertain sonucunu ve gerekçesini saklar. Talebin son müşteri mesajı esas alınır; eski alıntıdaki fiyat veya talep yeni taahhüde dönüştürülmez. Yeni değerlendirme mevcut taslak sürümünü değiştirir ve eski onayı geçersiz kılar. Satış dışı kayıt not_applicable durumundadır ve taslağa alınamaz. PDF/görsel incelemesi gerektiren adaylar otomatik kesinleştirilmez. Giden kutusu incelenmediğinden, daha yeni yanıt veya tamamlanma durumu gönderimden önce ayrıca kontrol edilmelidir. Onay yalnızca metin değerlendirmesidir; gönderim yetkisi veya gönderildi anlamına gelmez. Gerçek fiyat/termin içermeyen bilgi teyit yanıtları ile fiyatlandırılmış teklif ayrımı korunur.

## İşlem durdurma ve 11 Aralık 2026 hedefi

Kullanıcı talimatıyla eski yazışmalar yalnızca tarihsel inceleme içindir. Mevcut taslaklar silinmeden historical_hold durumuna alınır ve sürümleri artırılır; eski açık ekranlardan karar kaydedilemez. Gövde değişikliği veya içerik yeniden değerlendirmesi bu kilidi kaldırmaz. private_policy varsayılan study_only durumundadır. Hedef tarih 2026-12-11, satış hazır/satın alma hazır/kontroller geçti işaretleri başlangıçta sıfırdır. Tarih gelmesi hiçbir görevi veya maili otomatik başlatmaz. Geçici inceleme sunucusu mutasyon isteklerini 423 ile reddeder. DB karar yöntemi ayrıca active ve üç hazır işaretini birlikte ister; tarihsel kayıtlar bunlar ileride tamamlansa bile kilitli kalır. Bu sürümde üretim aktivasyon yolu eklenmedi.

Devreye alma hedefi şartlıdır. Satışın yeni mail alma, doğru yönlendirme/tekrar önleme, özel kayıt ve onay akışları; satın almanın tedarikçi, RFQ, maliyet karşılaştırma ve sipariş onayı akışları birlikte doğrulanmadan hazır sayılmaz. Satın alma için ayrı sentetik ortak akış modeli eklendi; gerçek tedarikçi ve operasyon bağlantıları henüz uygulanmış/doğrulanmış değildir. Sürekli çalışma ortamı, özel veri yedeği/kurtarma ve hata/yeniden başlatma kontrolleri de tamamlanmalıdır. İşleme alınacak yeni postalar için gerçek devreye alma anında klasör/UIDVALIDITY/UID başlangıç çizgisi alınmalı; eski postalar canlı kuyruğa taşınmamalıdır. Mail gönderimi ve satın alma ayrıca kullanıcının açık onayına bağlıdır. Mevcut kodda gönderim ve satın alma yürütme yolu yoktur.

## Gerçekte gönderilmiş cevapları salt okunur karşılaştırma

`npm run mail:sent` yalnızca özel inceleme ekranını başlatır. Parola kullanıcı tarafından girilir ve saklanmaz. LIST ile özel kullanım işareti Sent olan klasör seçilir; işaret yoksa yalnızca tek, bilinen Sent adı kabul edilir. Belirsiz durumda klasör tahmin edilmez. Klasör EXAMINE/salt okunur açılır. Tarih kapsamı en eski ilgili gelen mesajdan yedi gün öncesidir; aramadaki son en fazla 500 UID’nin envelope bilgisi incelenir. Yalnızca info@raendustri.com gönderenli, gelen mesaj kimliğine In-Reply-To ile bağlanan veya aynı alıcı/normalize konuya sahip cevaplar seçilir. Konu/alıcı eşlemesi kesin doğrulama sayılmaz ve ekranda belirtilir.

En fazla 20 eşleşen, henüz tam alınmamış gönderilmiş cevabın inline metni 64 KB sınırında PEEK ile alınır; ekler alınmaz. Tam metin alınmış cevap tekrar indirilmez. private_sent ve private_sent_cases tabloları repo dışındaki aynı özel DB içindedir. Bu kayıtlar eski talebi yeniden açmaz, taslağı değiştirmez veya onay oluşturmaz. İnceleme eksikse veya kapsama sınırı varsa açıkça gösterilir; eşleşme bulunamaması cevap verilmediğinin kanıtı değildir. Yeni gerçek Sent incelemesi güvenli kullanıcı girişi beklemektedir.

## Ortak satış / satın alma provası

`/agents` ekranı sabit sentetik talebi tedarik RFQ taslakları, teklif karşılaştırması, satın alma test onayı ve maliyetli satış test taslağı/onayı boyunca işler. Gerçek mailler bu akışa alınmaz. Ayrıntılar ve açık devreye alma engelleri [AGENT_WORKBENCH.md](AGENT_WORKBENCH.md) içinde. Sentetik provaların geçmesi, gerçek özel politikanın veya tarihsel mail kilidinin açılması anlamına gelmez.

## Yeni mail yönlendirmesi — gözlem kapısı

`npm run mail:routing` yalnızca özel yerel yönlendirme gözlem ekranını açar. İlk kullanıcı girişinde INBOX’un UIDVALIDITY/UIDNEXT üst sınırı ve gözlem zamanı kaydedilir; geçmiş başlıklar getirilmez. Sonraki kontroller yalnızca bu sabit çizgiden sonraki UID’leri alır. Çizgi sonraki kontrollerde otomatik ileri taşınmaz veya farklı UIDVALIDITY ile değiştirilmez. Kimlik düzeni değişirse tarama durur, yeniden doğrulama gerekir.

Gerçek mail alımının readHeaderBatch ve saveBatch yolu artık sunucu INTERNALDATE, In-Reply-To/References kimlikleri ve private_mail_routes karar kaydını birlikte işler. Mail kaydı, receipt, yönlendirme kararı ve checkpoint aynı transaction’dadır. Grup hatasında yarım yönlendirme veya ilerlemiş checkpoint kalmaz. İkinci kez aynı UID kararı çoğaltmaz. Eski kaynak kayıtlar yeniden yazılmaz; önceden alınan kayıtlar topluca yönlendirmeye geri doldurulmaz.

Eski gelen veya gönderilmiş mesaj kimliğine bağlı yeni cevap historical_archive inceleme etiketi alır; eski talep açılmaz. Yalnızca aynı konu/alıcı benzerliği varsa kesin bağ kabul edilmez, quarantine olur. Yanlış/eksik sunucu zamanı, aşırı veya geçersiz References metni güvenli incelemeye ayrılır. Mail Date başlığı başlangıç çizgisini geçmek için kullanılmaz.

Özel iletişim kartında e-posta ve müşteri/tedarikçi rolü kontrol edilmişse konuya göre sales_review veya purchasing_review önerisi üretilebilir. Bilinmeyen/çoklu rol, tedarikçinin kendisinin fiyat istediği belirsiz durum ve banka/fatura iletileri ayrı insan incelemesine gider. Bu başlık önerileri kesin içerik sınıflandırması değildir. Özel kartlar ve gerçek teklifler henüz kullanıcıdan sağlanmadı; örnek veriler gerçek karta aktarılmaz.

Veritabanı gözlem çizgisi yalnızca observation türünü kabul eder. Genel hazır işaretleri yanlışlıkla değiştirilse bile gözlem yeni iş başlatamaz. Gözlemden alınmış mail üzerinden gerçek talep oluşturma engellidir. HTTP gözlem ekranında devreye alma, çizgi sıfırlama, gönderme veya satın alma uç noktası yoktur. Üretim akışına geçiş ayrıca tasarlanıp kabul edilmeden bu kapı gözlem olarak kalır. Yeni kod bu aşamada sentetik/adversarial testlerden geçmiştir; güncel gerçek hesap gözlemi ayrıca güvenli giriş gerektirir.
