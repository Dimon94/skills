// Incremental patch for the Ant Design 5 Risk Console example.
// Uses window.__smyw helpers and reuses the original project's .ant-* classes directly.
(() => {
  const { ready, el, mark, remove, toast } = window.__smyw;

  ready('#app-content', () => {
    // 1. Header upgrades
    document.getElementById('hdr-crumb').innerHTML = '风控审核台 / <strong>订单风控审核工作台</strong>';
    const search = document.getElementById('hdr-search');
    search.placeholder = '搜索订单号 / 用户 ID / 设备指纹…';
    search.style.width = '300px';
    const hdrExtras = el(`<div style="display:inline-flex;align-items:center;gap:10px">
      <span class="ant-tag ant-tag-red">实时风控 · 12 单待审</span>
      <label style="display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--ant-text-2);cursor:pointer">
        <button class="ant-switch ant-switch-checked" id="p-switch" type="button"></button><span>自动刷新</span>
      </label>
      <button class="ant-btn" id="p-open-rules">规则阈值</button>
    </div>`);
    document.getElementById('hdr-actions').prepend(hdrExtras);
    mark(document.getElementById('app-header'), 'chg-header', 'modified');

    // 2. Insert 4-card KPI strip above filter card
    const kpis = el(`<section class="risk-kpis">
      <div class="ant-card"><div class="ant-card-body"><div class="ant-statistic-title">待人工复核</div><div class="ant-statistic-value">128 <span class="ant-tag ant-tag-red" style="vertical-align:middle">高危 12</span></div></div></div>
      <div class="ant-card"><div class="ant-card-body"><div class="ant-statistic-title">自动拦截率</div><div class="ant-statistic-value">84.2% <span style="font-size:12px;color:#389e0d">+3.1%</span></div><div class="ant-progress-outer"><div class="ant-progress-inner" style="width:84%"></div></div></div></div>
      <div class="ant-card"><div class="ant-card-body"><div class="ant-statistic-title">平均审核耗时</div><div class="ant-statistic-value">42s <span style="font-size:12px;color:var(--ant-text-3)">/ SLA 120s</span></div><div class="ant-progress-outer"><div class="ant-progress-inner" style="width:35%;background:var(--ant-success)"></div></div></div></div>
      <div class="ant-card"><div class="ant-card-body"><div class="ant-statistic-title">AI 归因采纳率</div><div class="ant-statistic-value" style="color:var(--ant-primary)">91.6%</div></div></div>
    </section>`);
    document.getElementById('app-content').prepend(kpis);
    mark(kpis, 'chg-kpi', 'added');

    // 3. Upgrade filter bar + mark legacy reset removed
    const tabs = document.getElementById('status-tabs');
    tabs.children[0].insertAdjacentElement('afterend', el(`<button class="ant-tabs-tab" style="color:#cf1322;font-weight:500">高危待审 (12)</button>`));
    remove('#btn-legacy-reset');
    const seg = el(`<div class="ant-segmented"><button class="ant-segmented-item ant-segmented-item-selected">全渠道</button><button class="ant-segmented-item">App</button><button class="ant-segmented-item">小程序</button><button class="ant-segmented-item">H5</button></div>`);
    const popWrap = el(`<div style="position:relative;display:inline-flex">
      <button class="ant-btn" id="p-pop-btn">高级筛选 ▾</button>
      <div class="ant-popover" id="p-pop">
        <div style="font-weight:600;margin-bottom:8px">高级筛选</div>
        <div style="margin-bottom:8px"><div style="font-size:12px;color:var(--ant-text-3);margin-bottom:4px">最低金额 (¥)</div><input class="ant-input" style="width:100%" value="5000"/></div>
        <div style="margin-bottom:10px"><div style="font-size:12px;color:var(--ant-text-3);margin-bottom:4px">规则分类</div><select class="ant-select" style="width:100%"><option>全部规则</option><option>设备聚合</option><option>代理 IP</option></select></div>
        <button class="ant-btn ant-btn-primary" style="width:100%" id="p-pop-ok">应用筛选</button>
      </div>
    </div>`);
    document.getElementById('risk-select').insertAdjacentElement('beforebegin', seg);
    document.getElementById('risk-select').insertAdjacentElement('afterend', popWrap);
    document.getElementById('filter-right').appendChild(el(`<button class="ant-btn ant-btn-primary ant-btn-dangerous" id="p-batch-btn">批量拦截 (3)</button>`));
    mark(document.getElementById('filter-card'), 'chg-filter', 'modified');

    // 4. Table incremental columns
    const headRow = document.getElementById('table-head-row');
    headRow.prepend(el(`<th style="width:36px"><input type="checkbox" checked/></th>`));
    headRow.children[5].insertAdjacentElement('beforebegin', el(`<th>命中规则</th>`));
    document.querySelectorAll('#table-body tr').forEach((tr, i) => {
      tr.prepend(el(`<td><input type="checkbox" ${i < 3 ? 'checked' : ''}/></td>`));
      tr.children[5].insertAdjacentElement('beforebegin', el(`<td><span class="ant-tag ant-tag-purple">${tr.dataset.rules}</span></td>`));
    });
    document.getElementById('pager-text').textContent = '共 412 条 · 已选 3 条';
    mark(document.getElementById('table-card'), 'chg-table', 'modified');

    // 5 & 6. Inspector: Graph button + AI Attribution Card + Rule Hits Collapse
    document.getElementById('meta-extra').appendChild(el(`<button class="ant-btn" id="p-open-graph" style="width:100%;margin-top:10px">查看黑产关联图谱 (4 单)</button>`));
    const aiCard = el(`<div class="ant-card" style="background:linear-gradient(180deg,#f0f5ff 0%,#fff 100%);border-color:#adc6ff">
      <div class="ant-card-head"><span>✨ AI 风险归因摘要</span><span class="ant-tag ant-tag-blue">置信度 94%</span></div>
      <div class="ant-card-body">
        <div style="font-size:13px;margin-bottom:8px">建议拦截：该设备 2 小时内关联 4 个新注册账号，均购买高折现虚拟卡，且出口 IP 命中历史黑产代理池。</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px"><span class="ant-tag">设备指纹 #FP-883</span><span class="ant-tag">代理池命中</span><span class="ant-tag">4 关联账号</span></div>
        <button class="ant-btn ant-btn-primary" id="p-ai-fill">一键填入拦截理由</button>
      </div>
    </div>`);
    const rulesCard = el(`<div class="ant-card">
      <div class="ant-card-head"><span>命中规则明细 (3)</span></div>
      <div class="ant-card-body">
        <div class="ant-collapse">
          <div class="ant-collapse-item ant-collapse-item-active"><button class="ant-collapse-header"><span>R-102 同设备短时多账号下单</span><span class="ant-tag ant-tag-red">+45 分</span></button><div class="ant-collapse-content">设备 FP-883 关联 4 个新号，累计尝试金额 ¥54,200。</div></div>
          <div class="ant-collapse-item"><button class="ant-collapse-header"><span>R-219 高危代理出口 IP</span><span class="ant-tag ant-tag-gold">+31 分</span></button><div class="ant-collapse-content">出口 IP 命中近 7 日黑产代理池。</div></div>
          <div class="ant-collapse-item"><button class="ant-collapse-header"><span>R-305 首单大额虚拟品</span><span class="ant-tag ant-tag-gold">+20 分</span></button><div class="ant-collapse-content">注册未满 72 小时首次下单超过 ¥10,000。</div></div>
        </div>
      </div>
    </div>`);
    document.getElementById('meta-card').insertAdjacentElement('afterend', rulesCard);
    document.getElementById('meta-card').insertAdjacentElement('afterend', aiCard);
    mark(aiCard, 'chg-ai', 'added');
    mark(rulesCard, 'chg-rules', 'added');

    // 7. Decision form upgrade
    document.getElementById('decision-title').textContent = '人工审核结论';
    document.getElementById('decision-reasons').innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:10px;font-size:12.5px">
      <label><input type="checkbox" checked/> 黑产团伙/设备聚合</label><label><input type="checkbox"/> 疑似盗卡支付</label>
      <label><input type="checkbox"/> 虚假收货地址</label><label><input type="checkbox"/> 正常大额误报</label></div>`;
    document.getElementById('decision-note').placeholder = '填写处置说明（同步客服与风控模型回流）…';
    document.getElementById('btn-block').textContent = '确认拦截并加黑';
    document.getElementById('decision-btns').appendChild(el(`<button class="ant-btn" id="p-escalate">升级专家复审</button>`));
    mark(document.getElementById('decision-card'), 'chg-decision', 'modified');

    // Interactive Overlays (Modal / AlertDialog / Drawer)
    document.body.append(
      el(`<div class="ant-modal-mask" id="m-rules"><div class="ant-modal"><div class="ant-modal-title"><span>规则阈值配置</span><button class="ant-btn ant-btn-sm" data-close="m-rules">✕</button></div><div style="margin-bottom:12px">自动拦截风险分阈值：<strong id="r-val">85</strong> 分<input type="range" min="50" max="99" value="85" id="r-rng" style="width:100%;margin-top:6px"/></div><div style="margin-bottom:12px">同设备 2h 最大下单数：<input class="ant-input" type="number" value="3" style="width:90px"/></div><div class="ant-modal-footer"><button class="ant-btn" data-close="m-rules">取消</button><button class="ant-btn ant-btn-primary" id="r-save">保存并生效</button></div></div></div>`),
      el(`<div class="ant-modal-mask" id="m-batch"><div class="ant-modal"><div class="ant-modal-title"><span>确认批量拦截 3 笔订单？</span></div><p style="font-size:13px;color:var(--ant-text-2);margin-bottom:12px">将立即冻结支付单并通知商户，合计金额 ¥37,740。</p><label style="font-size:13px"><input type="checkbox" checked/> 同时将设备指纹加入 30 天黑名单</label><div class="ant-modal-footer"><button class="ant-btn" data-close="m-batch">取消</button><button class="ant-btn ant-btn-primary ant-btn-dangerous" id="b-ok">确认批量拦截</button></div></div></div>`),
      el(`<div class="ant-drawer-mask" id="d-graph"><div class="ant-drawer"><div class="ant-drawer-header"><span>黑产关联图谱 · 设备 FP-883</span><button class="ant-btn ant-btn-sm" data-close="d-graph">关闭</button></div><div class="ant-drawer-body"><div style="height:190px;border:1px dashed #d9d9d9;border-radius:8px;background:#fafafa;display:flex;align-items:center;justify-content:center;color:var(--ant-text-3);font-size:12.5px">账号-设备-卡BIN 关系网络图（4 账号 / 2 银行卡 / 1 代理）</div><div class="ant-card"><div class="ant-card-head"><span>关联历史订单 (4)</span><button class="ant-btn ant-btn-sm ant-btn-primary ant-btn-dangerous" id="d-graph-block-all">一键拉黑关联账号</button></div><div class="ant-card-body" style="display:flex;flex-direction:column;gap:6px;font-size:12.5px"><div>#ORD-99412 · ¥18,600 · 待复核</div><div>#ORD-99408 · ¥6,240 · 待复核</div><div>#ORD-99384 · ¥24,500 · 已拦截</div><div>#ORD-99310 · ¥4,860 · 已拦截</div></div></div></div></div></div>`),
      el(`<div class="ant-modal-mask" id="m-graph-black" style="z-index:1100"><div class="ant-modal"><div class="ant-modal-title"><span>确认拉黑 4 个关联账号？</span><button class="ant-btn ant-btn-sm" data-close="m-graph-black">✕</button></div><p style="font-size:13px;color:var(--ant-text-2);margin-bottom:10px">将同步封禁与设备 <strong>FP-883</strong> 关联的 4 个账号（UID-882914 等）并冻结在途支付单，累计涉及 ¥54,200。</p><label style="display:flex;align-items:center;gap:6px;font-size:12.5px;margin-bottom:8px"><input type="checkbox" checked/> 同步封禁出口代理 IP 段 45.128.xx.0/24</label><div class="ant-modal-footer"><button class="ant-btn" data-close="m-graph-black">取消</button><button class="ant-btn ant-btn-primary ant-btn-dangerous" id="gb-ok">确认全部拉黑</button></div></div></div>`)
    );

    // Wire interactions
    document.getElementById('p-switch').onclick = (e) => e.currentTarget.classList.toggle('ant-switch-checked');
    document.getElementById('p-open-rules').onclick = () => document.getElementById('m-rules').classList.add('open');
    document.getElementById('r-rng').oninput = (e) => { document.getElementById('r-val').textContent = e.target.value; };
    document.getElementById('r-save').onclick = () => { document.getElementById('m-rules').classList.remove('open'); toast('风控阈值已更新'); };
    document.getElementById('p-batch-btn').onclick = () => document.getElementById('m-batch').classList.add('open');
    document.getElementById('b-ok').onclick = () => { document.getElementById('m-batch').classList.remove('open'); toast('已批量拦截 3 笔订单并加黑设备'); };
    document.getElementById('p-open-graph').onclick = () => document.getElementById('d-graph').classList.add('open');
    document.getElementById('d-graph-block-all').onclick = () => document.getElementById('m-graph-black').classList.add('open');
    document.getElementById('gb-ok').onclick = () => { document.getElementById('m-graph-black').classList.remove('open'); document.getElementById('d-graph').classList.remove('open'); toast('已拉黑 4 个关联账号及代理 IP'); };
    document.getElementById('p-pop-btn').onclick = (e) => { e.stopPropagation(); document.getElementById('p-pop').classList.toggle('open'); };
    document.getElementById('p-pop-ok').onclick = () => { document.getElementById('p-pop').classList.remove('open'); toast('已应用高级筛选'); };
    document.getElementById('p-ai-fill').onclick = () => { document.getElementById('decision-note').value = 'AI 归因确认：设备 FP-883 短时关联 4 个新号购买虚拟卡，命中黑产代理池，予以拦截并加黑设备。'; toast('已填入 AI 归因理由'); };
    document.getElementById('p-escalate').onclick = () => toast('已升级至风控专家复审队列');
    document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => document.getElementById(b.dataset.close).classList.remove('open'); });
    document.querySelectorAll('.ant-collapse-header').forEach((b) => { b.onclick = () => b.parentElement.classList.toggle('ant-collapse-item-active'); });
    document.querySelectorAll('.ant-segmented-item').forEach((b) => { b.onclick = () => { document.querySelectorAll('.ant-segmented-item').forEach((x) => x.classList.remove('ant-segmented-item-selected')); b.classList.add('ant-segmented-item-selected'); }; });
    document.addEventListener('click', () => document.getElementById('p-pop')?.classList.remove('open'));
  });
})();
