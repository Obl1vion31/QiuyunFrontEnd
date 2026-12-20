import '../styles/business-record-disclosure.css';

/** 延期说明与业务历史共用折叠标题与计数。 */
export function createRecordDisclosure(label:string,count:number,open=false){
 const root=document.createElement('details');root.className='business-record-disclosure';root.open=open;
 const heading=document.createElement('summary'),title=document.createElement('span');title.textContent=`${label} (${count})`;
 heading.append(title);root.append(heading);return root;
}
