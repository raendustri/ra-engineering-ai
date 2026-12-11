# Satış ve satın alma birlikte test alanı

Bu sürüm yalnızca yerel, sentetik prova sağlar. İki ajanın birlikte test edilmesi gerçek kullanım onayı değildir. Gerçek mail gönderimi, satın alma/sipariş yürütme veya aktivasyon adaptörü yoktur. Eski müşteri yazışmaları test alanına alınmaz.

## Açılış

`api-panel` klasöründe `npm ci`, panel parolası ayarı ve `npm start` sonrasında `/agents` açılır. İşletme merkeziyle aynı panel oturumunu kullanır. Kaynak kodda veya GitHub’da gerçek parola tutulmaz. Testler: `node --test api-panel/tests/*.test.mjs` (repo kökünden) veya `npm test` (api-panel içinde).

Test kayıtları mevcut operasyon SQLite dosyasında `agent_test_*` tablolarındadır. Gerçek özel posta veritabanıyla bağlantı kurulmaz. HTTP üzerinden yalnızca sabit örnek satış talebi yüklenebilir. Tedarikçiler `example.invalid` adresli örneklerdir. Alan doldurmadan örnek maliyet/tekliflerle ekran akışı denenebilir; bunlar gerçek stok, fiyat veya teknik doğrulama sayılmaz.

## Ortak akış

1. Sabit satış talebi bir defa yüklenir; tekrar yükleme yeni talep oluşturmaz.
2. Teknik şartname ve adetle en az iki doğrulanmış örnek tedarikçiye RFQ taslağı hazırlanır. Taslaklar benzersizdir; gönderilmez.
3. Örnek cevaplar kaydedilir. Adet, birim fiyat, nakliye, para birimi, kur doğrulama zamanı, teklif geçerliliği, termin, teknik uygunluk ve stok/tedarik teyidi denetlenir.
4. Karşılaştırma KDV hariç ve nakliye dahil toplam TRY maliyetini sıralar. Ucuz birim fiyat tek başına tercih sebebi değildir. Dövizli teklifte açık kur gerekir; 24 saatten eski veya gelecek tarihli doğrulama geçersizdir. Otomatik canlı kur veya tedarikçi doğrulaması yoktur.
5. En az iki geçerli teklif sonrası test tedarikçisi seçilir ve satın alma test değerlendirmesi kaydedilir. Bu işlem satın alma yapmaz.
6. Onaylı test tedarik maliyetine birim işleme, kurulum ve satış nakliye bedeli eklenir. Satış fiyatı maliyet üzerine ekleme yüzdesiyle hesaplanır; bu oran brüt kâr marjı değildir. V1 tutarları KDV hariçtir. KDV dahil/dahil değil teklif karıştırma veya vergi hesaplama yapılmaz. Teslim hedefi tedarikçi termininden kısa olamaz.
7. Satış test taslağı ve test onayı kaydedilir. `jointTestComplete` yalnızca sentetik provaların ortak durumudur. `liveEnabled`, `sendingEnabled` ve `purchasingEnabled` daima false kalır.

Her değişiklikte kayıt sürümü artar; eski ekrandan karar 409 ile reddedilir. Tedarik teklifi veya teknik şartname değişirse satın alma ve satış test onayları geçersizleşir. Şartname değişiminde eski teknik uygunluk da kaldırılır. Teklif/kur süresi dolarsa tekrar değerlendirme gerekir. SQLite transaction hata halinde teklif ve onay değişikliklerini birlikte geri alır. Denetim tablosu her test adımını kaydeder.

## Diğer tamamlanan güvenlik kontrolleri

- Tarihsel beklemeye alınan maillerin henüz gruplanmamış olanları da yeni işlem talebine dönüştürülemez. Önceden kurulmuş bağlantılar yalnızca okunabilir. Gövde veya içerik incelemesi tarihsel kilidi açmaz.
- `evaluateMailBoundary` gerçek aktivasyon anında alınacak kimlik sınırının saf karar fonksiyonudur. UID sınırı öncesi mailler ve eski sunucu INTERNALDATE kayıtları tarihsel kalır. UIDVALIDITY değişimi, farklı klasör veya eksik sunucu zamanı karantinaya gider. Kullanıcı kontrollü Date başlığıyla eski mail yeni sayılamaz. Bu kontrol alım transaction’ına yalnızca gözlem için bağlandı. private_route_baselines yalnızca observation türüne izin verir; gerçek aktivasyon veya otomatik işlem yolu yoktur.
- `createVerifiedSnapshot` SQLite backup API’siyle yeni bir dizine tutarlı yedek alır. Bütünlük ve foreign key kontrolü yapar, ayrı bir dosyaya geri açmayı doğrular ve SHA-256 manifesti yazar. Mevcut veritabanının üstüne yazmaz. Sentetik WAL testi ve özel veritabanında tek seferlik yedek/ayrı geri açma kontrolü başarılıdır. Düzenli görev, saklama politikası ve farklı cihaz kaybına karşı şifreli dış yedek henüz yoktur. Özel yedekler aynı kullanıcı ACL’i altındadır; repoya veya HTTP dosya servisine konulmaz.

SQLite backup API referansı: https://nodejs.org/download/release/v22.21.0/docs/api/sqlite.html#sqlitebackupsource-db-path-options

## Devreye almadan önce hâlâ gerekli

- Gözlem yönlendirmesinin gerçek hesapta kabulü ve ancak ayrıca onaylanan üretim başlangıç çizgisine geçiş tasarımı. Gözlem çizgisi üretim onayı değildir; yeni taleplerin gerçek satış/satın alma akışına bağlanması hâlâ kapalıdır.
- Gerçek tedarikçi kartları, teknik şartnameler, malzeme/işleme maliyetleri, fiyat geçerlilikleri ve kur/masraf kaynakları; gerçek senaryolarla satın alma-satış kabul testleri.
- Kişi/rol bazlı yetki, işlem sahipliği ve denetim; mevcut panel tek yönetici test parolası kullanır.
- Sürekli servis, özel veri erişimi, düzenli yedek/saklama/kurtarma işletimi ve hata bildirimleri. Mevcut PC’de yerel prova, 7/24 hizmet doğrulaması değildir.
- Birlikte kullanıcı kabulü ve açık devreye alma kararı. Hedef tarih gelmesi bunların yerini tutmaz. Mail gönderimi ve satın alma yürütmesi ayrıca açık kullanıcı onayına bağlıdır; bu pakette bu yollar eklenmedi.

Gerçek özel politika `study_only`, satış/satın alma/kontroller işaretleri sıfır kalır. Bu belge veya sentetik test ekranı bunları değiştirmez. Satın alma test modeli uygulanmıştır; gerçek satın alma ajanı hazır ilan edilmemiştir.

Gerçek veri için ilk istenecekler [AGENT_DATA_REQUIREMENTS.md](AGENT_DATA_REQUIREMENTS.md) içinde. Düzenli kayıt yoksa küçük bir başlangıç setiyle ilerlenir; bilinmeyen maliyet sıfır varsayılmaz.

## İşletme kontrolünün mevcut durumu ve hedefi

Yerel gözlem ekranına `/control` salt okunur yönetim özeti eklendi: gözlemde bekleyen/belirsiz kayıtlar, insan kontrolü adayları, eski iş kilitlerinin toplamları, denetim kayıt sayısı ve hazırlık listesi. Bu uç session doğrulaması ister; POST kabul etmez, eski içerikleri döndürmez ve veritabanında hiçbir değişiklik yapmaz. Hazır işaretlerinin değişmesi veya yeni kayıt sayısı gerçek kabul testini tamamlamaz. Gerçek hesapta ilk başlangıç sınırı alma doğrulandı; başlangıç sonrası yeni mail kabulü hâlâ bekliyor. Birleşik üretim paneli ve işletim kontrolleri tamamlanmış değildir.

Şu anda `/agents` sentetik ortak prova ekranıdır; ayrı yerel `mail:routing` ekranı gerçek hesap için yalnızca gözlem sunar. Birleşik üretim yönetim paneli, sürekli çalışan mail alıcısı ve işletim alarmı henüz yoktur. Gözlem ekranı son kontrol sonucunu, Türkiye saatini, değişmeyen başlangıç zamanını, toplam kayıt ve gösterilen son 100 kaydı bildirir. Başarılı başlangıç, yeni kayıt, sentetik bağlantı hatası ve sayfa yenilemesi tarayıcıda kontrol edildi; mail başlığındaki HTML metni çalıştırılmadan gösterildi. Routing modu eski kayıtları yeniden sınıflandırmaz ve politika bayrakları değiştirilse bile taslak/karar yazma uçlarını kapalı tutar.

Hedef yönetim ekranı için tamamlanması gerekenler:

- Satış ve satın alma için tek durum görünümü: son başarılı alım, yeni/belirsiz/işlem dışı kayıtlar, sorumlu ve hata durumu.
- Fiyatın kaynağı, teknik şartname/revizyon ve güncel maliyetlerle birlikte onay bekleyen taslaklar; değişiklikte onay geçersizleşmesi.
- Yönetici ve çalışan yetkileri, kim/ne zaman/ne değiştirdi denetimi.
- İki ajanı birlikte durduracak kalıcı kontrol ve yeniden başlatma onayı. Durdurma kontrollerinin arka plandaki işleyici tarafından uygulanması ayrıca test edilmeli; yalnızca ekranda düğme yeterli değildir.
- Yedeklerin sağlığı, bağlantı kesintisi ve bekleyen iş uyarıları; sürekli servis gözetimi.

Bugünkü güvenlik işlemlerin hiç açılmamasıyla sağlanır. Test onayı mail gönderme veya sipariş verme yetkisi değildir. Gerçek hesap doğrulamasında kullanıcı şifreyi geçici yerel ekrana girer; ilk kontrol yalnızca başlangıç sınırını alır. Yeni mail yönlendirmesini doğrulamak için daha sonra bu sınırdan sonraki bir geliş gerekir. Bu kontrol ajanları başlatmaz.
