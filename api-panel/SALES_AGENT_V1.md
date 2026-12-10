# RA Satış Ajanı V1

Bu sürüm sentetik test içindir. Kural tabanlı sınıflandırıcı kullanır; harici AI çağrısı veya ücreti yoktur. Gerçek mail alımı, IMAP/SMTP bağlantısı ve gönderim uygulanmamıştır. Canlı ChatGPT Sites uygulamasının kaynakları bu repoda bulunmadığından o uygulama değiştirilmez.

## Yerel kullanım

Node >=22.16 gerekir. Mevcut panelin DASHBOARD_PASSWORD ayarıyla `server.mjs` başlatılır. Varsayılan adres `http://127.0.0.1:4848/operations`; girişten sonra Satış ajanı bağlantısı `/sales` ekranını açar. `node --test` tüm testleri çalıştırır.

Üç sabit örnek: fiyat talebi (rfq), ek içeren belirsiz talep (review), bilgilendirme (other). HTTP alımı yalnızca örnek kimliği kabul eder; dışarıdan müşteri mail içeriği kabul etmez. Teklif ve belirsiz talepler taslak/onay kaydı oluşturur. Diğer mailler yalnızca kayıt edilir. Müşteri, sipariş, maliyet veya stok kayıtları otomatik oluşturulmaz/değiştirilmez.

SQLite tabloları aynı operasyon veritabanına eklenir. Message-ID ve içerik özeti benzersizdir; kayıt, taslak ve denetim kaydı aynı işlem içinde yazılır. Tekrarlanan alım yeni işlem üretmez. Ekler yalnızca ad, tür ve boyut metadata’sıdır; dosya içeriği alınmaz veya açılmaz. Liste ekranı son 250 kayıt / 500 denetim olayını gösterir.

Onay/reddet kararı açıklama gerektirir, yalnızca bekleyen taslakta bir kez uygulanır ve denetime kaydedilir. `approved` yalnızca taslak değerlendirme durumudur; gönderim yetkisi veya gönderildi anlamına gelmez. Tüm kararlar mevcut ortak panel yöneticisi kimliğiyle kaydedilir; kişi bazlı kullanıcı/rol yönetimi henüz yoktur. Taslak düzenleme ve gerçek teklif fiyatlandırması bu sürümün kapsamı dışındadır.

## Barındırma ve sonraki kapılar

Mevcut PC test için uygundur; PC kapanırsa servis durur. İnternete açılmadan önce HTTPS, kalıcı özel disk, yedekleme, ayrı kullanıcı yetkileri ve servis yönetimi gerekir. .env ve .data dizinleri Git dışında tutulur; veritabanı dışarıya servis edilmez. Gerçek müşteri verisi test örneklerine veya public repoya eklenmemelidir.

Turhost cPanel’de görülen PHP Cron, bu sürekli çalışan Node sunucusunu çalıştırabildiğini kanıtlamaz. Node/SSH desteği sağlayıcı tarafından doğrulanmalı; destek yoksa Node ve kalıcı disk sunan ayrı sunucu değerlendirilmelidir. Herhangi bir satın alma yapılmamıştır.

Planlanan IMAP raendustri.com:993 TLS ve SMTP raendustri.com:465 TLS, info@raendustri.com hesabı için henüz test edilmemiştir. Gerçek alım aşamasında şifre güvenli biçimde yerelde girilmeli, TLS sertifikası doğrulanmalı, UIDVALIDITY/UID ile tekrar alım, bağlantı hataları ve ek güvenliği ayrıca geliştirilmelidir. Gerçek gönderim açık kullanıcı onayı gerektirir ve bu sürümde gönderim yolu yoktur. CNC programı üretimi veya çalıştırılması yoktur.
