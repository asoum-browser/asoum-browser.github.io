# وسيط عصوم

برنامج صغير على Cloudflare Workers يمرّر رزم مكالمات متصفّح عصوم بين الأجهزة. يعطي كل جهاز رقمًا مؤقّتًا، فلا يعرف طرف عنوان الآخر. الرزم مشفّرة من جهاز إلى جهاز ولا يستطيع فتحها، ولا يكتب شيئًا في سجلّ. والمخزن الوحيد فيه مجموع ما استُهلك من رصيد اليوم.

The call relay of the Asoum browser (Cloudflare Workers and Durable Objects). It forwards end-to-end encrypted packets between temporary numbers, cannot open them, and keeps no logs.

```
npx wrangler deploy
```
