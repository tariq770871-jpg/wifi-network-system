# دفع قائمة النيبرز من الراوتر إلى النظام (بدون وصول عن بُعد)

بدل فتح Winbox/API على الإنترنت، الراوتر نفسه يرسل قائمة `/ip neighbor`
إلى النظام **فقط عندما تتغير** — السكربت يفحص القائمة محليًا كل 30 ثانية
ويحسب بصمة لها، ولا يتصل بالخادم إلا إذا اختلفت البصمة عن آخر إرسال ناجح.

## التثبيت على كل راوتر

1. افتح Terminal في Winbox وأنت داخل شبكة الراوتر.
2. الصق السكربت أدناه بعد استبدال قيمتين فقط:
   - `PUT_ROUTER_TOKEN_HERE` ← توكن هذا الراوتر الخاص (يُولَّد وقت النشر ويُحفَظ مجزّأً في الخادم)
   - `PUT_ROUTER_HOST_HERE` ← عنوان DDNS الشبكة كما هو مضبوط في النظام (حقل MikroTik Host للشبكة)
3. تأكد من عمل ساعة الراوتر (NTP) — تُستخدم `sent_at` لحماية ضد إعادة إرسال لقطات قديمة.

```routeros
/system script remove [find name="push-neighbors"]
/system scheduler remove [find name="push-neighbors30s"]

/system script add name="push-neighbors" policy=fetch,read source={
  :global pushFp
  :if ([:typeof $pushFp] = "nothing") do={ :set pushFp "" }

  :local url "https://desktop-em2scqa.tail71fda9.ts.net/api/devices/discovery/push"
  :local token "PUT_ROUTER_TOKEN_HERE"
  :local routerHost "PUT_ROUTER_HOST_HERE"

  :local fp ""
  :local items ""
  :local count 0

  :foreach n in=[/ip neighbor find] do={
    :local mac [/ip neighbor get $n mac-address]
    :local ip [/ip neighbor get $n address]
    :local id [/ip neighbor get $n identity]
    :if ([:typeof $id] = "nothing") do={ :set id "" }
    :set id [:replace $id "\"" ""]
    :set id [:replace $id "\\" ""]
    :local ifc [/ip neighbor get $n interface]
    :if ([:typeof $ip] = "nothing") do={ :set ip "" }
    :if ([:typeof $ifc] = "nothing") do={ :set ifc "" }

    :set fp ($fp . $mac . "|" . $ip . "|" . $id . "|" . $ifc . ";")
    :if ($count > 0) do={ :set items ($items . ",") }
    :set items ($items . "{\"mac_address\":\"" . $mac . "\",\"ip_address\":\"" . $ip . "\",\"identity\":\"" . $id . "\",\"interface\":\"" . $ifc . "\"}")
    :set count ($count + 1)
  }

  :if ($fp = $pushFp) do={ :return "unchanged" }

  :local own ""
  :local firstOwn true
  :foreach e in=[/interface/ethernet find] do={
    :local omac [/interface/ethernet get $e mac-address]
    :if (!$firstOwn) do={ :set own ($own . ",") }
    :set firstOwn false
    :set own ($own . "\"" . $omac . "\"")
  }

  :local stamp ([/system clock get date] . "T" . [/system clock get time])
  :local body ("{\"router_host\":\"" . $routerHost . "\",\"sent_at\":\"" . $stamp . "\",\"complete\":true,\"count\":" . $count . ",\"own_macs\":[" . $own . "],\"neighbors\":[" . $items . "]}")

  :local res [/tool fetch url=$url http-method=post http-header-field="content-type: application/json\r\nx-discovery-token: $token" http-data=$body mode=https check-certificate=yes keep-result=yes]
  :local resData ($res->"data")
  :if ([:typeof $resData] != "nothing" && [:find $resData "\"success\":true"] != -1) do={ :set pushFp $fp }
}

/system scheduler add name="push-neighbors30s" interval=30s start-time=startup policy=fetch,read on-event=push-neighbors comment="Send MikroTik neighbors to WiFi system only when changed"
```

## ماذا يفعل السكربت بالضبط

- يقرأ `/ip neighbor` (نفس قائمة Winbox) محليًا كل 30 ثانية دون أي اتصال خارجي.
- يحسب بصمة من `MAC|IP|identity|interface` لكل جار؛ إن لم تتغير عن آخر إرسال ناجح **ينتهي فورًا بلا إرسال**.
- عند أي تغيّر يرسل القائمة الكاملة الحالية مرة واحدة (ليميّز الخادم من اختفى)، ولا يحفظ البصمة الجديدة إلا بعد رد نجاح صريح من الخادم — فشل الإرسال يعني إعادة المحاولة في الفحص التالي.
- الحمولة تحمل `complete:true` و`count` و`sent_at`؛ الخادم يرفض أي دفعة ناقصة العدد أو أقدم من آخر مقبولة من ذلك الراوتر، ويرفض التوكن الخاطئ لأي راوتر آخر.
- السكربت بصلاحية `fetch,read` فقط: لا يعدّل أي إعداد شبكة، ولا يفتح منافذ، ولا يعيد تشغيل الراوتر.

## التحقق والإيقاف

تشغيل يدوي فوري للتجربة:

```routeros
/system script run push-neighbors
```

الإيقاف والحذف الكامل (يعود الراوتر كما كان حرفيًا):

```routeros
/system scheduler remove [find name="push-neighbors30s"]
/system script remove [find name="push-neighbors"]
```

## ملاحظات تشغيل

- بعد إعادة تشغيل الراوتر تُصفَّر البصمة المحفوظة، فيُرسل القائمة مرة واحدة للتزامن — سلوك مقصود.
- ظهور جهاز يُكتشف خلال ثوانٍ؛ اختفاؤه ينتظر انتهاء مدة بقاء الجار في بروتوكول الاكتشاف على الراوتر نفسه.
- إن فشل TLS (`check-certificate`) فغالبًا شهادات النظام قديمة — حدّث شهادات CA على الراوتر ولا تعطل التحقق إلا مؤقتًا للتشخيص.
- التوكنات الحقيقية لا توضع في المستودع أبدًا — تُولَّد وقت النشر وتُحفَظ مجزّأة (SHA-256) في عمود `sites.discovery_push_token_hash` بالخادم ويُلصق النص الصافي في سكربت الراوتر فقط.
