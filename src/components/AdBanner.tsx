<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="utf-8">
  <meta name="referrer" content="unsafe-url">
  <style>
    * {
      margin: 0;
      padding: 0;
      box-sizing: border-box;
    }
    body {
      overflow: hidden;
      display: flex;
      justify-content: center;
      align-items: flex-start;
      background: transparent;
    }
  </style>
</head>
<body>
  <!-- banner用とswitch用の両方のクラスを付与 -->
  <div id="ad-slot" class="admax-ads admax-switch" style="display:inline-block;"></div>

  <script>
    (function() {
      var params = new URLSearchParams(window.location.search);
      var id = params.get('id');

      if (!id || !/^[a-f0-9]+$/i.test(id)) {
        return;
      }

      var slot = document.getElementById('ad-slot');
      slot.setAttribute('data-admax-id', id);

      // 通常バナー(banner)と切替(switch)の両方を登録し、AdMax側で一致した方で描画させる
      window.admaxads = window.admaxads || [];
      window.admaxads.push({ admax_id: id, type: 'banner' });
      window.admaxads.push({ admax_id: id, type: 'switch' });

      var script = document.createElement('script');
      script.src = 'https://adm.shinobi.jp/st/t.js';
      script.async = true;
      document.body.appendChild(script);
    })();
  </script>
</body>
</html>
