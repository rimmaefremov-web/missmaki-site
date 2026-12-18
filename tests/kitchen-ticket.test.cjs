const {test}=require('node:test'),assert=require('node:assert/strict');
const K=require('../kitchen/printing.js');
const item=(sku,name,quantity=1)=>({sku,name,quantity,price:50});
test('kitchen ticket sorts actual SKU variants and gifts without modifying the stored order',()=>{
 const order={number:4827,pickup_number:3,fulfillment:'delivery',total:4850,items:[
  item('33:0','Соус — Спайси'),item('31:0','Суши — Лосось'),item('33:2','Соус — Цезарь'),item('6:0','Цезарь — Курица'),item('33:3','Соус — Унаги'),item('34:x','Палочки',3),item('35:x','Имбирь',2),item('36:x','Васаби',2),item('32:0','Запечённые мидии киви'),item('30:0','Спайси гункан — Лосось'),item('20:x','Сет Филадельфия'),item('33:1','Соус — Соевый',3),item('16:0','Суши-пицца'),item('27:x','Сет Унаги'),item('','Подарочный ролл: проверить оригинал документа; без подтверждения 500 ₽')
 ]};const before=JSON.stringify(order),p=K.parts(order);
 assert.deepEqual(p.main.map(i=>i.sku),['20:x','27:x','6:0','30:0','31:0','32:0','16:0']);
 assert.deepEqual(p.extras.map(i=>i.sku),['33:1','35:x','36:x','34:x','33:3','33:2','33:0']);
 assert.equal(p.gift,'● РОЛЛ В ПОДАРОК');assert.equal(K.itemText(p.extras[3]),'● Палочки — 3 пары');assert.equal(JSON.stringify(order),before);
 const blocks=K.blocks(order);assert.equal(blocks[0].text,'ЗАКАЗ № 4827');assert.equal(blocks[1].text,'ЯЧЕЙКА № 3');assert.equal(blocks.at(-1).text,'ИТОГО: 4850 ₽');
});
test('kitchen ticket removes exact generated notices but preserves customer instructions and raw records',()=>{
 const customer='Позвонить по приезде.\nНе добавлять кунжут.\nНе добавлены приборы в предыдущем заказе — проверьте, пожалуйста.';
 const raw=customer+'\n🎂 ПОДАРОЧНЫЙ РОЛЛ 0 ₽ (стоимость 500 ₽). При получении проверить ОРИГИНАЛ документа: день рождения именно сегодня. Без документа получить 500 ₽ за ролл.\nДополнения подтверждены. Не добавлены: Соевый соус, Васаби.';
 assert.equal(K.cleanComment(raw),customer);
 const order={number:1,items:[],fulfillment:'pickup',total:100,comment:raw,payment:'При получении: карта / СБП / наличные'};
 const b=K.blocks(order);assert.equal(b.at(-1).text,'КОММЕНТАРИЙ:\n'+customer);assert(!b.some(x=>x.text.includes('Дополнения подтверждены')||x.text.includes('СБП')));assert.equal(order.comment,raw);assert(!b.some((x,i)=>x.role==='rule'&&b[i-1]?.role==='rule'));
 assert.equal(K.blocks({...order,comment:''})[1].text,'ЯЧЕЙКА № —');
});
test('legacy names, unknown items, preorder schedule and selected variants remain present',()=>{
 const rows=[item('','Соус Кимчи'),item('','Цезарь — Креветка'),item('','Соус Унаги'),item('','Суши-пицца'),item('','Мидии'),item('','Гункан с лососем'),item('','Сет Унаги'),item('','Палочки',12),item('','Новое блюдо'),item('','Цезарь соус'),item('','Спайси соус')];
 assert.deepEqual(K.parts({items:rows}).main.map(i=>i.name),['Сет Унаги','Цезарь — Креветка','Гункан с лососем','Мидии','Суши-пицца','Новое блюдо']);
 assert.equal(K.itemText(rows[7]),'● Палочки — 12 пар');assert.equal(K.parts({items:rows}).extras.length,5);
 const blocks=K.blocks({items:rows,timing:'preorder',fulfillment:'pickup',requested_date:'2030-01-02',requested_time:'18:30:00',total:99,comment:'<script>customer text</script>'});
 assert(blocks.some(b=>b.text==='Дата и время: 02.01.2030 к 18:30'));assert.equal(blocks.at(-1).text,'КОММЕНТАРИЙ:\n<script>customer text</script>');
});
