import {Buffer} from 'node:buffer';
// A separate uncompressed ZIP for each ordered media range. CRC-32 and both headers
// are known before streaming so that neither the Worker nor the PC buffers a video.
const table=Uint32Array.from({length:256},(_,n)=>{
 for(let j=0;j<8;j++)n=n&1?(n>>>1)^0xedb88320:n>>>1;
 return n>>>0;
});
export function crc32(b,prev=0){
 let crc=prev^0xffffffff;
 for(let i=0;i<b.length;i++)crc=table[(crc^b[i])&255]^(crc>>>8);
 return (crc^0xffffffff)>>>0;
}
export function archiveHeaders(name,length,checksum){
 const encoded=Buffer.from(name),h=Buffer.alloc(30+encoded.length);
 h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6);
 h.writeUInt16LE(33,12);h.writeUInt32LE(checksum,14);h.writeUInt32LE(length,18);h.writeUInt32LE(length,22);
 h.writeUInt16LE(encoded.length,26);encoded.copy(h,30);
 const dir=Buffer.alloc(46+encoded.length);
 dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(20,4);
 h.copy(dir,6,4,30);encoded.copy(dir,46);
 const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);
 end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);end.writeUInt32LE(dir.length,12);end.writeUInt32LE(length+h.length,16);
 return [h,Buffer.concat([dir,end])];
}
