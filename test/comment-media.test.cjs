const {test}=require('node:test');const assert=require('node:assert/strict');
const photoFixture=require('./fixtures/scraptik-photo-comment.json');
test('actual failing ScrapTik response recognizes origin_url and crop_url',async()=>{
 const {detectCommentMedia:d}=await import('../src/services/commentMedia.js');
 const result=d(photoFixture);
 assert.equal(result.hasMedia,true);
 assert.equal(result.type,'photo');
 assert.equal(result.urls.length,6);
 assert.match(result.url,/image-origin\.jpeg$/);
 const cropOnly={image_list:[{crop_url:photoFixture.image_list[0].crop_url}]};
 assert.equal(d(cropOnly).hasMedia,true);
 assert.match(d(cropOnly).url,/image-medium\.jpeg$/);
});
test('unknown media containers are distinguished from absent media',async()=>{
 const {detectCommentMedia:d}=await import('../src/services/commentMedia.js');
 assert.equal(d({content_type:3,image_list:[{new_field:{uri:'asset'}}]}).type,'unsupported_media');
 assert.equal(d({text:'hello',image_list:[]}).type,'media_unavailable');
});
test('recognizes direct sticker URLs and nested variants',async()=>{const {detectCommentMedia:d}=await import('../src/services/commentMedia.js');for(const value of ['https://example.org/a.webp',{url_list:['https://example.org/a.webp']},{high_resolution_url:{url_list:['https://example.org/a.webp']}}])assert.equal(d({sticker:{animated_url:value}}).type,'sticker_animated');});
test('empty media containers do not hide valid alternatives',async()=>{const {detectCommentMedia:d}=await import('../src/services/commentMedia.js');assert.equal(d({images:[],image_list:[{display_image:{url_list:['https://example.org/a.png']}}]}).hasMedia,true);assert.equal(d({cmt_sticker_struct:{},sticker:{static_url:'https://example.org/a.webp'}}).hasMedia,true);});
test('missing media remains unknown; avatars and text URLs are ignored',async()=>{const {detectCommentMedia:d}=await import('../src/services/commentMedia.js');assert.equal(d({text:'https://example.org/',user:{avatar:'https://example.org/a.png'}}).type,'media_unavailable');assert.equal(d({sticker:'javascript:alert(1)'}).hasMedia,false);});
