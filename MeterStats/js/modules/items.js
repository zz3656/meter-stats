/**
 * 物品模块 — 增删改 + 借还 + 表格渲染。
 * 
 * 替代: render_tables.js (物品表 + 借出/归还记录)。
 */

// ==================== 数据刷新 ====================

function refreshItems() {
    Api.items.list().then(function(res) {
        // ⚠️ 后端 GET /api/items 返回分页对象 {data:[...], total, page, limit}，
        // 不是裸数组。直接塞进 State 会让 renderItemTable 里 items.map 抛错，
        // 表现为"提交成功但列表永远显示空"。
        var list = Array.isArray(res) ? res : ((res && res.data) || []);
        State.set("items", list);
        renderItemTable(list);
        // 借出/归还历史也在这份数据里（每行的 lend_records），必须一起重画，
        // 否则借出后历史表还是空的 —— 看起来像"记录没保存"。
        renderLendHistory(list);
    }).catch(function(err) {
        showAlert("加载物品数据失败: " + err);
    });
}

// ==================== CRUD 操作 ====================

function addItem(name, qty, unit, note, noteImages) {
    Api.items.create({
        name: name, qty: parseFloat(qty) || 0, unit: unit, note: note,
        note_image_filenames: noteImages || []
    })
        .then(function() { refreshItems(); })
        .catch(function(err) { showAlert("添加失败: " + err); });
}

function updateItem(id, fields) {
    Api.items.update(id, fields).then(function() { refreshItems(); })
        .catch(function(err) { showAlert("更新失败: " + err); });
}

function deleteItem(id) {
    Api.items.delete(id).then(function() { refreshItems(); })
        .catch(function(err) { showAlert("删除失败: " + err); });
}

function lendItem(id, borrower, qty, note, borrowerImages) {
    Api.items.lend(id, {
        borrower: borrower,
        qty: parseFloat(qty),
        note: note,
        // 借出人这一栏既可以写名字也可以直接传图，图片随该字段一起提交
        borrower_image_filenames: borrowerImages || []
    })
        .then(function() { refreshItems(); })
        .catch(function(err) { showAlert("借出失败: " + err); });
}

function returnItem(id, qty, note, returnBy, returnByImages) {
    Api.items.return(id, {
        qty: parseFloat(qty),
        note: note,
        return_by: returnBy || '',
        return_by_image_filenames: returnByImages || []
    })
        .then(function() { refreshItems(); })
        .catch(function(err) { showAlert("归还失败: " + err); });
}

// ==================== 表格渲染 (替代 renderItemTable + renderLendHistory) ====================

function renderItemTable(items) {
    var tbody = document.querySelector('#item-table tbody');
    if (!tbody) return;
    if (!items || items.length === 0) {
        tbody.innerHTML = emptyRowHtml(7, {
            icon: 'package', title: '还没有物品记录',
            hint: '在上方表单登记工具 / 耗材,登记后可以借出与归还',
        });
        return;
    }
    if (typeof initHoverPreview === 'function') initHoverPreview();
    tbody.innerHTML = items.map(function(it) {
        var safeName = escapeHtml(it.name);
        var safeUnit = escapeHtml(it.unit || '');
        var safeNote = escapeHtml(it.note || '');
        var totalQty = it.qty || 0;
        var lentQty = it.lent_qty || 0;
        var availableQty = totalQty - lentQty;
        var canLend = availableQty > 0;
        var canReturn = lentQty > 0;
        var actionBtns = [];
        if (canLend) {
            actionBtns.push('<button class="save-btn" data-action="lend-item" data-id="' + it.id + '" data-name="' + safeName + '" data-available="' + availableQty + '" data-unit="' + safeUnit + '">借出</button>');
        }
        if (canReturn) {
            actionBtns.push('<button class="btn btn-secondary btn-sm" data-action="return-item" data-id="' + it.id + '" data-name="' + safeName + '" data-lent="' + lentQty + '" data-unit="' + safeUnit + '">归还</button>');
        }
        actionBtns.push('<button class="del-btn" data-action="del-item" data-id="' + it.id + '">删除</button>');
        // 备注 + 图片预览（点开看大图，与申购页一致）
        var noteImgs = it.note_image_filenames || [];
        var noteCell = safeNote + noteImgs.map(function(fn) {
            return '<img src="' + getDutyImageUrl(fn) + '" data-full="' + getDutyImageUrl(fn) + '" data-hover-preview="1" ' +
                'onclick="openLightbox(this.dataset.full)" title="备注图片" ' +
                'style="width:26px;height:26px;object-fit:cover;border-radius:4px;cursor:pointer;vertical-align:middle;margin-left:4px;" />';
        }).join('');
        return '<tr>' +
            '<td>' + safeName + '</td>' +
            '<td><strong>' + totalQty + '</strong></td>' +
            '<td>' + availableQty + '</td>' +
            '<td>' + lentQty + '</td>' +
            '<td>' + safeUnit + '</td>' +
            '<td>' + (noteCell || '—') + '</td>' +
            '<td>' + actionBtns.join(' ') + '</td>' +
        '</tr>';
    }).join('');

    // 绑定删除按钮
    tbody.querySelectorAll('[data-action="del-item"]').forEach(function(btn) {
        btn.addEventListener('click', function() {
            var id = btn.dataset.id;
            showModal({ title: '删除物品', body: '确定删除该物品?这会从列表移除(已申购入库的不影响)。', icon: 'alert', confirmText: '删除', confirmKind: 'danger' })
                .then(function(ok) {
                    if (!ok) return;
                    Api.items.delete(id).then(function() {
                        showAlert('已删除', 'success');
                        refreshItems();
                    }).catch(function(e) { showAlert('删除失败:' + e.message, 'error'); });
                });
        });
    });

    // 绑定借出按钮
    tbody.querySelectorAll('[data-action="lend-item"]').forEach(function(btn) {
        btn.addEventListener('click', function() {
            openLendModal(btn.dataset.id, btn.dataset.name, parseInt(btn.dataset.available), btn.dataset.unit);
        });
    });

    // 绑定归还按钮
    tbody.querySelectorAll('[data-action="return-item"]').forEach(function(btn) {
        btn.addEventListener('click', function() {
            openReturnModal(btn.dataset.id, btn.dataset.name, parseInt(btn.dataset.lent), btn.dataset.unit);
        });
    });
}

/** 人名字段单元格：有名字显示名字，只有图片就显示缩略图 */
function _personCell(name, images) {
    var out = '';
    if (name) out += escapeHtml(name);
    (images || []).forEach(function(fn) {
        out += '<img src="' + getDutyImageUrl(fn) + '" data-full="' + getDutyImageUrl(fn) + '" data-hover-preview="1" ' +
            'onclick="openLightbox(this.dataset.full)" ' +
            'style="width:26px;height:26px;object-fit:cover;border-radius:4px;cursor:pointer;vertical-align:middle;margin-left:4px;" />';
    });
    return out || '—';
}

/** 借出/归还照片缩略图（绿框 = 归还时拍的） */
function _lendThumbs(r) {
    var out = [];
    (r.image_filenames || []).forEach(function(fn) {
        out.push('<img src="' + getDutyImageUrl(fn) + '" data-full="' + getDutyImageUrl(fn) + '" data-hover-preview="1" ' +
            'title="借出照片" onclick="openLightbox(this.dataset.full)" ' +
            'style="width:26px;height:26px;object-fit:cover;border-radius:4px;cursor:pointer;margin-right:2px;" />');
    });
    (r.return_image_filenames || []).forEach(function(fn) {
        out.push('<img src="' + getDutyImageUrl(fn) + '" data-full="' + getDutyImageUrl(fn) + '" data-hover-preview="1" ' +
            'title="归还照片" onclick="openLightbox(this.dataset.full)" ' +
            'style="width:26px;height:26px;object-fit:cover;border-radius:4px;cursor:pointer;margin-right:2px;border:2px solid var(--success);" />');
    });
    return out.length ? out.join('') : '—';
}

/** 渲染借出/归还历史 (替代 renderLendHistory) */
function renderLendHistory(items) {
    var tbody = document.querySelector('#lend-history-table tbody');
    var empty = document.getElementById('lend-history-empty');
    if (!tbody) return;

    var rows = [];
    if (typeof initHoverPreview === 'function') initHoverPreview();
    (items || []).forEach(function(it) {
        var records = it.lend_records || [];
        records.forEach(function(r) {
            rows.push(Object.assign({}, r, { item_name: it.name, item_unit: it.unit || '', item_id: it.id }));
        });
    });

    if (rows.length === 0) {
        tbody.innerHTML = '';
        if (empty) empty.style.display = 'block';
        return;
    }
    if (empty) empty.style.display = 'none';

    rows.sort(function(a, b) { return (b.lend_date || '').localeCompare(a.lend_date || ''); });

    var statusText = { lent: '借用中', returned: '已归还' };
    var statusColor = { lent: 'var(--warn)', returned: 'var(--success)' };

    tbody.innerHTML = rows.map(function(r) {
        var returnQty = (typeof r.return_qty === 'number') ? r.return_qty : 0;
        var returnDate = r.return_date || (r.status === 'returned' ? '—' : '');
        return '<tr>' +
            '<td>' + escapeHtml(r.lend_date || '—') + '</td>' +
            '<td>' + escapeHtml(r.item_name || '—') + '</td>' +
            '<td>' + _personCell(r.borrower, r.borrower_image_filenames) + '</td>' +
            '<td>' + (r.qty != null ? r.qty : 0) + ' ' + escapeHtml(r.item_unit || '') + '</td>' +
            '<td>' + returnQty + ' ' + escapeHtml(r.item_unit || '') + '</td>' +
            '<td>' + escapeHtml(returnDate || '—') + '</td>' +
            '<td>' + _personCell(r.return_by, r.return_by_image_filenames) + '</td>' +
            '<td>' + _lendThumbs(r) + '</td>' +
            '<td><span style="color:' + (statusColor[r.status] || 'var(--text-muted)') + ';font-weight:510;">' + (statusText[r.status] || r.status || '—') + '</span></td>' +
            '<td>' + escapeHtml(r.note || r.return_note || '—') + '</td>' +
            '<td><button class="del-btn" data-action="del-lend-record" data-item-id="' + r.item_id + '" data-record-id="' + r.id + '">删除</button></td>' +
        '</tr>';
    }).join('');

    // 绑定删除借出记录按钮（仅管理员/主管，后端有权限校验）
    tbody.querySelectorAll('[data-action="del-lend-record"]').forEach(function(btn) {
        btn.addEventListener('click', function() {
            var itemId = btn.dataset.itemId, recordId = btn.dataset.recordId;
            showModal({ title: '删除借出记录', body: '确定删除这条借出/归还记录？这会从历史中移除（未归还部分将自动扣回可借数量）。', icon: 'alert', confirmText: '删除', confirmKind: 'danger' })
                .then(function(ok) {
                    if (!ok) return;
                    Api.items.deleteLendRecord(itemId, recordId).then(function() {
                        showAlert('已删除记录', 'success');
                        refreshItems();
                    }).catch(function(e) { showAlert('删除失败:' + (e && e.message ? e.message : e), 'error'); });
                });
        });
    });
}

// ==================== 弹窗管理 (替代 openLendModal + openReturnModal) ====================

function openLendModal(id, name, available, unit) {
    document.getElementById('lend-item-id').value = id;
    document.getElementById('lend-item-name').textContent = name;
    document.getElementById('lend-available-qty').textContent = available + ' ' + unit;
    var qtyEl = document.getElementById('lend-qty');
    qtyEl.value = available;   // 预填全部可借数量，可自行改小
    qtyEl.max = available;
    qtyEl.readOnly = false;    // 显式确保可编辑（防被其他逻辑置只读）
    document.getElementById('lend-borrower').value = '';
    document.getElementById('lend-note').value = '';
    if (typeof resetFieldImages === 'function') resetFieldImages(['lend-borrower']);
    document.getElementById('lend-modal-backdrop').classList.add('show');
    qtyEl.focus();
    qtyEl.select();
}

function closeLendModal() {
    document.getElementById('lend-modal-backdrop').classList.remove('show');
}

function openReturnModal(id, name, lent, unit) {
    document.getElementById('return-item-id').value = id;
    document.getElementById('return-item-name').textContent = name;
    document.getElementById('return-lent-qty').textContent = lent + ' ' + unit;
    document.getElementById('return-qty').value = lent;
    document.getElementById('return-qty').max = lent;
    document.getElementById('return-note').value = '';
    var byEl = document.getElementById('return-by');
    if (byEl) byEl.value = '';
    if (typeof resetFieldImages === 'function') resetFieldImages(['return-by']);
    document.getElementById('return-modal-backdrop').classList.add('show');
}

function closeReturnModal() {
    document.getElementById('return-modal-backdrop').classList.remove('show');
}

// ==================== 导出 ====================

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { refreshItems, addItem, updateItem, deleteItem, lendItem, returnItem,
                       renderItemTable, renderLendHistory, openLendModal, closeLendModal, openReturnModal, closeReturnModal };
}
