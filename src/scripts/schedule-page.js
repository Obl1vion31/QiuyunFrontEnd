import {navigate} from 'astro:transitions/client';
import { beginWrite, showReceipt } from './business-write';
import {saveResultUnknownMessage} from '../db/business-messages';
import {scheduleDisplayMonth} from './schedule-display';
import {trackFormChanges} from './form-changes';
import {resetPublicationNote,updatePublicationNote} from './publication-note-identity';
import {canCreateRevision} from '../db/content-version-rules';
import {initializePlacement} from './schedule-placement-ui';
import {getInspector} from './business-inspector';
import {businessConfirm,closeBusinessDialog,bindBusinessBackdrop} from './business-dialog';
import {applyBusinessPermissions,mayOperate} from './business-permissions';
function initialize(){

      const root=document.querySelector('[data-inspector-name]');if(!root||root.dataset.scheduleReady)return;root.dataset.scheduleReady='true';
      const {clientRows,clientCategories,actorRole,requestedRow,delayThresholdMs,selectedMonth}=JSON.parse(document.querySelector('#schedule-page-config').textContent);
      const rows = clientRows;
      const categories = clientCategories;
      const dialog = document.querySelector('#schedule-dialog');
      const form = document.querySelector('#schedule-form');
      const title = document.querySelector('#dialog-title');
      const context = document.querySelector('#dialog-context');
      const version = dialog.querySelector('.dialog-version');
      const revisionOnly = document.querySelector('[data-revision-only]');
      const sourcePreview = document.querySelector('[data-source-preview]');
      const promotionHelp = document.querySelector('[data-promotion-help]');
      const promotionPreview = document.querySelector('[data-promotion-preview]');
      const usageChangeField = document.querySelector('.usage-change-field');
      const categoryHelp = document.querySelector('[data-category-help]');
      const categoryRequired = document.querySelector('[data-category-required]');
      const message = document.querySelector('.form-message');
      const submitButton = form.querySelector('button[type="submit"]');
      const inspector = root.closest('[data-inspector]');
      const inspectorEdit = document.querySelector('[data-inspector-edit]');
      const inspectorRevise = document.querySelector('[data-inspector-revise]');
      const inspectorDerived = document.querySelector('[data-inspector-derived]');
      const inspectorPublication = document.querySelector('[data-inspector-publication]');
      const cancelForm = inspector.querySelector('[data-inspector-cancel-form]');
      const cancelDisclosure = cancelForm.closest('details');
      const moreOperations = cancelDisclosure.parentElement;
      const cancelReason = cancelForm.elements.namedItem('reason');
      const cancelError = cancelForm.querySelector('[data-inspector-delete-error]');
      const collapseCancel = cancelForm.querySelector('[data-inspector-cancel-collapse]');
      const confirmCancel = cancelForm.querySelector('[data-inspector-delete]');
      let cancellingSchedule = false;
      const publicationDialog = document.querySelector('#publication-dialog');
      
      const publicationForm = document.querySelector('#publication-form');
      let dirty = false;
      let mode = 'new';
      let activeRecord;
      let publicationDirty=false,detailScroll=0,priorFocus=null,leaving,viewGeneration=0;
      const sheet=document.querySelector('#schedule-panel');
      const pageLife=new AbortController();
      pageLife.signal.addEventListener('abort',()=>delete document.documentElement.dataset.schedulePanelOpen);
      document.addEventListener('astro:before-swap',()=>pageLife.abort(),{once:true});
      const isView=name=>sheet.open&&sheet.dataset.view===name;
      let placement;
      const formChanges=trackFormChanges(form,()=>{dirty=formChanges.dirty;});
      const publicationChanges=trackFormChanges(publicationForm,()=>{publicationDirty=publicationChanges.dirty;});
      const cancelChanges=trackFormChanges(cancelForm,()=>{
        if(cancelChanges.dirty)inspector.dataset.dirty='true';
        else if(!inspector.querySelector('form[data-dirty=true]'))controller.setClean();
      });
      function resetCancellation(){
        cancelDisclosure.open=false;
        moreOperations.open=false;
        cancelForm.reset();
        cancelReason.removeAttribute('aria-invalid');
        cancelError.textContent='';
        cancelChanges.capture();
      }
      const bookingForm=dialog.querySelector('#booking-form');
      const panelDirty=()=>bookingForm?.dataset.dirty==='true'||formChanges.dirty||publicationChanges.dirty||cancelChanges.dirty||placement?.isDirty()||inspector.dataset.dirty==='true';
      const markClean=()=>{if(bookingForm)bookingForm.dataset.dirty='false';formChanges.capture();publicationChanges.capture();placement?.clean();resetCancellation();dirty=false;publicationDirty=false;form.dataset.dirty='false';publicationForm.dataset.dirty='false';inspector.dataset.dirty='false';inspector.querySelectorAll('form[data-dirty]').forEach(f=>f.dataset.dirty='false');document.documentElement.dataset.unsaved=String(!!document.querySelector('form[data-dirty=true]'));};
      async function mayLeavePanel(){
        if(cancellingSchedule||sheet.querySelector('[data-write-state=busy]'))return false;
        if(!panelDirty())return true;
        if(leaving)return leaving;
        leaving=businessConfirm('有尚未保存的修改，是否放弃？').then(accepted=>{if(accepted)markClean();return accepted;}).finally(()=>leaving=undefined);
        return leaving;
      }
      // 窗口尺寸变化时，让当前版本和阶段保持可见。
      const fitTracks=new ResizeObserver(()=>{
        for(const selected of inspector.querySelectorAll('[data-inspector-path] [aria-current],.promotion-stage-node.is-current')){
          const track=selected.parentElement;
          track.scrollLeft=selected.offsetLeft-(track.clientWidth-selected.offsetWidth)/2;
        }
      });
      fitTracks.observe(inspector);
      pageLife.signal.addEventListener('abort',()=>fitTracks.disconnect(),{once:true});
      let panelTransition,returnFocus='[data-inspector-edit]';
      function showView(name,resume=true){
        viewGeneration++;
        if(sheet.dataset.view==='detail')detailScroll=inspector.querySelector('[data-inspector-body],.inspector-body')?.scrollTop??0;
        if(!sheet.open||sheet.dataset.closing==='true'){if(!sheet.open)priorFocus=document.activeElement;sheet.showModal();document.documentElement.dataset.schedulePanelOpen='true';}
        sheet.dataset.view=name;
        inspector.hidden=name!=='detail';dialog.hidden=name!=='form';publicationDialog.hidden=name!=='publication';
        document.querySelector('#placement-dialog').hidden=name!=='placement';
        sheet.setAttribute('aria-labelledby',name==='placement'?'placement-title':name==='detail'?'schedule-detail-title':name==='form'?'dialog-title':'publication-title');
        const target=name==='placement'?document.querySelector('#placement-dialog'):name==='detail'?inspector:name==='form'?dialog:publicationDialog;
        target.querySelector('footer')?.prepend(result);
        if(name!=='detail'){
          returnFocus=name==='publication'?'[data-inspector-publication]':name==='placement'?'[data-inspector-placement]':mode==='revision'?'[data-inspector-revise]':'[data-inspector-edit]';
          const post=target.querySelector('[data-task-name]');
          const editing=name!=='form'||mode!=='new';
          post.textContent=editing&&activeRecord?activeRecord.contentName:field('bookingId').value?field('contentName').value:'';
          if(name!=='form'&&activeRecord)target.querySelector('[data-task-version]').textContent='V'+activeRecord.versionNumber;
        }
        panelTransition?.cancel();
        if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
          panelTransition=target.animate([{opacity:.25},{opacity:1}],{duration:190,easing:'ease-out'});
        document.dispatchEvent(new CustomEvent('business:schedule-panel-view',{detail:{view:name,id:activeRecord?.id}}));
        if(name==='detail'){const body=inspector.querySelector('[data-inspector-body],.inspector-body');if(body)body.scrollTop=detailScroll;if(resume)document.dispatchEvent(new CustomEvent('business:schedule-detail-resumed'));}
      }
      const controller=getInspector(inspector,{
        render:id=>fillInspector(rows.find(row=>row.id===id)),
        isDirty:panelDirty,canLeave:mayLeavePanel,
        surface:{open:()=>showView('detail',false),close:async()=>{await closeBusinessDialog(sheet);if(!sheet.open)delete document.documentElement.dataset.schedulePanelOpen;}},
      });
      async function closePanel(){
        if(!await mayLeavePanel())return;
        viewGeneration++;
        if(controller.selected)controller.close();
        else{await closeBusinessDialog(sheet);if(!sheet.open)delete document.documentElement.dataset.schedulePanelOpen;priorFocus?.isConnected&&priorFocus.focus({preventScroll:true});}
      }
      async function returnToDetail(){if(!await mayLeavePanel())return;if(!activeRecord){await closePanel();return;}showView('detail');inspector.querySelector(returnFocus)?.focus({preventScroll:true});}
      sheet.addEventListener('cancel',event=>{event.preventDefault();void closePanel();});
      bindBusinessBackdrop(sheet,()=>void closePanel(),pageLife.signal);
      sheet.addEventListener('close',()=>{delete document.documentElement.dataset.schedulePanelOpen;});
      const result=document.createElement('div');result.className='schedule-save-result';result.hidden=true;result.setAttribute('role','status');
      const resultText=document.createElement('span'),retry=document.createElement('button');retry.type='button';retry.className='business-action-secondary';retry.textContent='重新读取';
      const viewMonth=document.createElement('a');viewMonth.className='business-action-secondary';viewMonth.hidden=true;result.append(resultText,viewMonth,retry);
      const monthHref=(month,id)=>{
        const url=new URL(location.href);url.searchParams.set('month',month);url.searchParams.set('view','schedule');
        for(const key of ['status','promotion'])url.searchParams.delete(key);
        if(id)url.searchParams.set('row',id);else url.searchParams.delete('row');url.hash='';
        return url.pathname+url.search;
      };
      const showSavedLocation=(target,record)=>{
        viewMonth.hidden=true;
        if(target.pending){resultText.textContent='已提交审核，生效前保留原安排。';return;}
        const month=record?scheduleDisplayMonth(record):target.month;
        const outside=month&&month!==selectedMonth;
        resultText.textContent=outside?`已保存，显示在 ${month}`:target.publication?'发布登记已保存':'已保存';
        if(outside){viewMonth.textContent=record?.actualPublishAt||target.publication?'查看实发月份':'查看排期月份';viewMonth.href=monthHref(month,target.id);viewMonth.hidden=false;}
      };
      let savedTarget=null, receiptTimer;
      retry.addEventListener('click',async()=>{if(retry.dataset.reload==='true'){if(!document.querySelector('form[data-dirty=true]')||await businessConfirm('刷新将放弃当前页面未保存的修改，是否继续？')){document.documentElement.dataset.unsaved='false';location.reload();}}else if(savedTarget)void finishSaved(savedTarget,controller.selected!==savedTarget.id||!sheet.open);});
      async function finishSaved(target,preserveView=false){
        const originatingView=viewGeneration;
        clearTimeout(receiptTimer);result.classList.remove('is-saved');savedTarget=target;markClean();result.hidden=false;
        resultText.textContent=target.pending?'已提交审核，正在更新展示…':'已保存，正在更新展示…';viewMonth.hidden=true;retry.hidden=true;delete retry.dataset.reload;retry.textContent='重新读取';
        form.querySelector('[type=submit]').disabled=true;publicationForm.querySelector('[type=submit]').disabled=true;form.querySelector('.sheet-body').inert=true;publicationForm.querySelector('.sheet-body').inert=true;
        try{
          await refreshRange();
          let record=rows.find(row=>row.id===target.id);
          if(!record&&target.id){
            const url=new URL(location.href);url.searchParams.set('month',target.month);for(const key of ['status','promotion','row'])url.searchParams.delete(key);url.searchParams.set('view','schedule');
            const response=await fetch(url,{headers:{Accept:'text/html'},cache:'no-store',signal:pageLife.signal});if(!response.ok)throw Error();
            const fresh=new DOMParser().parseFromString(await response.text(),'text/html'),config=JSON.parse(fresh.querySelector('#schedule-page-config').textContent);record=config.clientRows.find(row=>row.id===target.id);if(record)rows.push(record);
          }
          showSavedLocation(target,record);savedTarget=null;
          if(!target.id || !sheet.open)showReceipt(target.pending?'已提交审核':target.cancelled?'排期已取消':target.publication?'发布登记已保存':'排期已保存');
          if(!sheet.open||preserveView||originatingView!==viewGeneration){const selected=rows.find(row=>row.id===controller.selected);if(selected&&sheet.dataset.view==='detail')fillInspector(selected);return;}
          if(record){activeRecord=record;if(controller.selected===record.id)fillInspector(record);controller.open(record.id,document.querySelector('[data-inspect-id="'+CSS.escape(record.id)+'"]')??document.querySelector('[data-open-new]'));inspector.focus({preventScroll:true});}
          else await closePanel();
          if(!target.pending&&viewMonth.hidden&&record){
            result.classList.add('is-saved');
            receiptTimer=setTimeout(()=>{if(result.classList.contains('is-saved'))result.hidden=true;},2400);
          }
        }catch(error){if(pageLife.signal.aborted)return;resultText.textContent=target.pending?'已提交审核，展示更新失败。请重新读取。':error.code==='MONTH_STAGE_CHANGED'?'已保存，本月核对阶段已变化，请刷新页面。':'已保存，展示更新失败。请重新读取。';retry.hidden=false;if(error.code==='MONTH_STAGE_CHANGED'){retry.dataset.reload='true';retry.textContent='刷新页面';}}
        finally{form.querySelector('[type=submit]').disabled=!!savedTarget;publicationForm.querySelector('[type=submit]').disabled=!!savedTarget;form.querySelector('.sheet-body').inert=!!savedTarget;publicationForm.querySelector('.sheet-body').inert=!!savedTarget;}
      }
      async function refreshRange(){
        const position={x:scrollX,y:scrollY},url=new URL(location.href);url.searchParams.delete('row');
        const response=await fetch(url,{headers:{Accept:'text/html'},cache:'no-store',signal:pageLife.signal});if(!response.ok)throw Error('读取失败');
        const fresh=new DOMParser().parseFromString(await response.text(),'text/html'),config=JSON.parse(fresh.querySelector('#schedule-page-config').textContent);
        const planData=fresh.querySelector('[data-monthly-calendar-plan]'),calendarPlan=planData?JSON.parse(planData.textContent):null;
        const panel=document.querySelector('[data-arrangement-stage]'),next=fresh.querySelector('[data-arrangement-stage]');
        if(panel&&next&&panel.dataset.arrangementStage!==next.dataset.arrangementStage)throw Object.assign(Error('本月阶段已变化'),{code:'MONTH_STAGE_CHANGED'});
        rows.splice(0,rows.length,...config.clientRows);
        const permissionData=fresh.querySelector('#business-permissions');if(permissionData){document.querySelector('#business-permissions').textContent=permissionData.textContent;}
        for(const selector of ['.status-strip','.workflow-queue-nav','.arrangement-content','.arrangement-heading','[data-arrangement-details]']){
          const current=document.querySelector(selector),other=fresh.querySelector(selector);
          if(current&&other){
            const expanded=[...current.querySelectorAll('[data-schedule-comparison-row] details[open]')].map(node=>node.closest('[data-schedule-comparison-row]').dataset.scheduleComparisonRow);
            current.replaceChildren(...other.childNodes);
            for(const id of expanded){const disclosure=current.querySelector('[data-schedule-comparison-row="'+CSS.escape(id)+'"] details');if(disclosure)disclosure.open=true;}
          }
        }
        if(!panel){const current=document.querySelector('.content-stage'),other=fresh.querySelector('.content-stage');if(current&&other)current.replaceChildren(...other.childNodes);}
        const oldForm=document.querySelector('[data-arrangement-form]'),newForm=fresh.querySelector('[data-arrangement-form]');
        if(oldForm&&newForm){oldForm.dataset.fingerprint=newForm.dataset.fingerprint;oldForm.dataset.planId=newForm.dataset.planId;}
        for(const node of document.querySelectorAll('[data-arrangement-count],[data-arrangement-planned]')){
          const key=node.hasAttribute('data-arrangement-count')?'data-arrangement-count':'data-arrangement-planned',other=fresh.querySelector('['+key+']');if(other)node.textContent=other.textContent;
        }
        const records=document.querySelector('[data-schedule-records]');if(records)records.textContent=JSON.stringify(rows);
        document.dispatchEvent(new CustomEvent('business:schedule-range-updated',{detail:{rows,plan:calendarPlan}}));
        bindRange();applyBusinessPermissions();window.scrollTo(position.x,position.y);
      }


      const field = (name) => form.elements.namedItem(name);
      const dependencyPairs=[['dependencyProposedAt','提出需求'],['dependencyReceivedAt','收到需求'],['dependencyRequiredBy','最晚提需求'],['dependencyFollowUpAt','催办'],['dependencyEscalatedAt','报风险']];
      const configureDateTime = (control, configuration) => control.closest('[data-datetime-field]').dispatchEvent(new CustomEvent('business:datetime-configure',{bubbles:true,detail:configuration}));
      const dependencyFields=form.querySelector('[data-schedule-dependency-fields]');
      const dependencyRows=dependencyFields.querySelector('[data-dependency-supplements]');
      const dependencyTemplate=dependencyFields.querySelector('[data-dependency-supplement-template]');
      const addDependency=dependencyFields.querySelector('[data-add-dependency-supplement]');
      let supplementKey=0;
      const addSupplement = (value='', focus=false) => {
        const fragment=dependencyTemplate.content.cloneNode(true);
        const group=fragment.querySelector('[data-datetime-field]');
        for(const input of group.querySelectorAll('input')){
          const id=input.id+'-'+(++supplementKey);
          const label=group.querySelector('label[for="'+input.id+'"]');
          if(label)label.htmlFor=id;
          input.id=id;
        }
        const remove=fragment.querySelector('[data-remove-dependency-supplement]');
        remove.addEventListener('click',()=>{
          remove.closest('.dependency-supplement').remove();
          addDependency.disabled=false;
          form.dispatchEvent(new Event('input',{bubbles:true}));
          addDependency.focus({preventScroll:true});
        });
        dependencyRows.append(fragment);
        configureDateTime(group.querySelector('[data-datetime-value]'),{value});
        addDependency.disabled=dependencyRows.childElementCount>=50;
        if(focus)group.querySelector('[data-datetime-date]').focus();
      };
      addDependency.addEventListener('click',()=>addSupplement('',true));
      const loadSupplements = (values, canEdit) => {
        dependencyRows.replaceChildren();
        if(canEdit)values.forEach(value=>addSupplement(value));
        addDependency.disabled=!canEdit||dependencyRows.childElementCount>=50;
      };
      const setInspectorText = (selector, value) => {
        const node = inspector.querySelector(selector);
        if (node) node.textContent = value || '—';
      };
      const inspectorCompletion = inspector.querySelector('[data-inspector-completion]');
      const setInspectorCompletion = (record) => {
        inspectorCompletion.className = 'inspector-completion publish-' + record.completionState;
        if (inspectorCompletion.textContent !== record.completionLabel) inspectorCompletion.textContent = record.completionLabel;
      };
      function setCancellationEligibility(record){
        const eligible=actorRole==='admin'&&!record.actualPublishAt;
        moreOperations.dataset.businessEligible=String(eligible);
        moreOperations.hidden=!eligible||!mayOperate('schedule.delete');
      }
      const fillInspector = (record) => {
        if (!record) return;
        activeRecord = record;
        inspector.querySelector('.inspector-actions').dataset.collaborationResource=`schedule:${record.id}`;
        inspector.querySelector('.inspector-actions').dataset.collaborationLabel=record.contentName;
        inspector.dataset.selectedId = record.id;
        setInspectorText('[data-inspector-version]', `V${record.versionNumber}`);
        setInspectorText('[data-inspector-kind]', record.workType === 'revision' ? '改帖' : '新做帖');
        setInspectorText('[data-inspector-category]', record.categoryName ? `${record.subjectName} / ${record.categoryName}` : record.subjectName);
        setInspectorText('[data-inspector-name]', record.contentName);
        setInspectorText('[data-inspector-promotion]', record.promotionLabel);
        setInspectorText('[data-inspector-planned]', record.plannedDisplay);
        setInspectorText('[data-inspector-actual]', record.actualDisplay);
        setInspectorCompletion(record);
        const historyNote=inspector.querySelector('[data-note-history]');
        const withoutLink=!!record.actualPublishAt&&!record.publicationUrl;
        const legacyId=withoutLink?record.legacyNoteId:null;
        historyNote.hidden=!withoutLink;
        historyNote.querySelector('[data-note-identity]').hidden=!legacyId;
        historyNote.querySelector('[data-historical-message]').hidden=!legacyId;
        historyNote.querySelector('[data-missing-note]').hidden=!!legacyId;
        historyNote.querySelector('[data-current-note-id]').textContent=legacyId??'';
        const copyNote=historyNote.querySelector('[data-copy-id]');
        copyNote.dataset.copyId=legacyId??'';
        copyNote.textContent='复制';
        setInspectorText('[data-inspector-delay-label]',record.delayLabel);inspector.querySelector('[data-inspector-delay-label]').hidden=!record.delayLabel;
        const dependency=inspector.querySelector('[data-inspector-dependency]');
        const facts=dependency.querySelector('[data-dependency-facts]');
        facts.replaceChildren();
        const dates=dependencyPairs.map(([name,label])=>[label,record[name]]);
        const supplements=(record.dependencySupplements??[]).map((date,index)=>['收到补充需求 '+(index+1),date]);
        dates.splice(2,0,...supplements);
        for(const [label,date] of dates){
          if(!date)continue;
          const row=document.createElement('div');const term=document.createElement('dt');const value=document.createElement('dd');
          term.textContent=label;value.textContent=date.replace('T',' ');row.append(term,value);facts.append(row);
        }
        dependency.open=false;dependency.hidden=!facts.childElementCount&&!record.dependencyNote;
        const note=dependency.querySelector('[data-dependency-note]');note.textContent=record.dependencyNote??'';note.hidden=!record.dependencyNote;
        const chain=rows.filter(row=>row.contentId===record.contentId).sort((a,b)=>a.versionNumber-b.versionNumber);
        const path=inspector.querySelector('[data-inspector-path]');
        path.closest('.inspector-version').hidden=chain.length<2;
        setInspectorText('[data-inspector-revision-summary]',record.revisionSummary);
        inspector.querySelector('[data-inspector-revision-section]').hidden=!record.revisionSummary;
        path.replaceChildren();
        for(const item of chain){
          if(path.childElementCount){
            const arrow=document.createElement('span');
            arrow.setAttribute('aria-hidden','true');arrow.textContent='→';path.append(arrow);
          }
          const chip=document.createElement('button');
          chip.type='button';chip.textContent='V'+item.versionNumber;
          chip.title=item.contentName+' · '+item.plannedDisplay;
          chip.setAttribute('aria-label','查看 V'+item.versionNumber+' '+item.contentName);
          if(item.id===record.id)chip.setAttribute('aria-current','step');
          else chip.addEventListener('click',async()=>{
            if(!await mayLeavePanel()||activeRecord?.id!==record.id||!sheet.open)return;
            const month=scheduleDisplayMonth(item);
            if(month!==selectedMonth){
              const url=new URL(monthHref(month,item.id),location.href);
              url.searchParams.delete('editReview');
              await navigate(url.pathname+url.search);
            }else{
              openInspector(item);
              path.querySelector('[aria-current]')?.focus({preventScroll:true});
            }
          });
          path.append(chip);
        }
        requestAnimationFrame(()=>{
          const current=path.querySelector('[aria-current]');
          if(current)path.scrollLeft=Math.max(0,current.offsetLeft-path.clientWidth/2+current.offsetWidth/2);
        });
        inspectorRevise.dataset.businessEligible=String(canCreateRevision(record));
        inspectorRevise.hidden = inspectorRevise.dataset.businessEligible!=='true'||!mayOperate('schedule.revise');
        inspectorEdit.disabled=!mayOperate('schedule.edit')&&!mayOperate('schedule.reschedule')&&!mayOperate('schedule.overdueReschedule');
        inspectorDerived.hidden = record.childVersionNumber == null;
        inspectorDerived.textContent = record.childVersionNumber == null ? '' : `已派生 V${record.childVersionNumber}`;
        inspectorPublication.textContent = record.actualPublishAt ? '查看／编辑发布登记' : '发布登记';
        inspectorPublication.dataset.businessOperation=record.actualPublishAt?'schedule.publish schedule.correctPublication':'schedule.publish';
        inspectorPublication.hidden=!mayOperate('schedule.publish')&&!(record.actualPublishAt&&mayOperate('schedule.correctPublication'));
        if(controller.selected!==record.id||record.actualPublishAt&&cancelReason.value)resetCancellation();
        setCancellationEligibility(record);
        document.dispatchEvent(new CustomEvent('business:schedule-selected', { detail: record }));
      };
      const openInspector = record => {
        if (!record) return;
        const trigger = document.querySelector(`[data-inspect-id="${CSS.escape(record.id)}"]`);
        if (!inspector.dataset.inspectorReady) inspector.dataset.selectedId = record.id;
        inspector.dispatchEvent(new CustomEvent('business:inspector-select', {detail:{id:record.id,trigger}}));
      };
      const updatePromotionPreview = () => {
        const promoted = field('isPromoted').checked;
        const actual = mode === 'edit' ? activeRecord?.actualPublishAt : null;
        promotionPreview.hidden = !(mode === 'edit' && promoted && activeRecord?.isPromoted && actual);
        const changingToNonPromotion = mode === 'edit' && activeRecord?.isPromoted && !promoted;
        usageChangeField.hidden = !changingToNonPromotion;
        field('usageChangeReason').required = changingToNonPromotion;
        if (!promoted) {
          field('promotionStatus').value = 'none';
          promotionPreview.textContent = '非推广';
          return;
        }
        if (!actual) {
          field('promotionStatus').value = 'pending';
          promotionPreview.textContent = '待推广 · 尚未登记';
          return;
        }
        if (
          mode === 'new'
          || mode === 'revision'
          || !activeRecord?.actualPublishAt
          || !activeRecord?.isPromoted
        ) {
          field('promotionStatus').value = 'awaiting_promotion';
          promotionPreview.textContent = '待开始推广 · 实发后在每日复盘确认测试';
          return;
        }
        field('promotionStatus').value = activeRecord.promotionStatus;
        promotionPreview.textContent = activeRecord.promotionLabel;
      };
      const clearErrors = () => {
        message.textContent = '';
        form.querySelectorAll('[data-error]').forEach((node) => node.textContent = '');
        form.querySelectorAll('[aria-invalid="true"]').forEach((node) => node.removeAttribute('aria-invalid'));
      };
      const updateCategoryOptions = (selectedValue = '') => {
        const subjectId = field('subjectId').value;
        const categorySelect = field('categoryId');
        const matching = categories.filter((category) => category.subjectId === subjectId);
        categorySelect.replaceChildren();
        const prompt = document.createElement('option');
        prompt.value = '';
        prompt.textContent = matching.length ? '请选择帖子分类' : '请先选择学科';
        categorySelect.append(prompt);
        matching.forEach((category) => {
          const option = document.createElement('option');
          option.value = category.id;
          option.textContent = category.name;
          categorySelect.append(option);
        });
        categorySelect.disabled = matching.length === 0;
        categorySelect.required = matching.length > 0;
        categoryRequired.hidden = matching.length === 0;
        categoryHelp.textContent = '';
        categorySelect.value = matching.some((category) => category.id === selectedValue) ? selectedValue : '';
      };
      const setRecordValues = (record) => {
        field('subjectId').value = record.subjectId ?? '';
        updateCategoryOptions(record.categoryId ?? '');
        for (const [name, value] of Object.entries(record)) {
          const control = form.elements.namedItem(name);
          if (control instanceof HTMLInputElement && control.type === 'checkbox') control.checked = Boolean(value);
          else if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement || control instanceof HTMLTextAreaElement) control.value = String(value ?? '');
        }
      };
      const openForm = async (nextMode, record, selectedDate = '', booking) => {
        if(savedTarget){await finishSaved(savedTarget,true);if(savedTarget)return;}record=rows.find(row=>row.id===record?.id)??record;if(!await mayLeavePanel())return;
        if(nextMode==='revision'&&(!record||!canCreateRevision(record)))return;
        result.hidden=true;
        const carry=!booking&&selectedDate&&nextMode==='new'?document.querySelector('[data-monthly-plan-pool]')?.dataset.scheduleId:null;
        if(carry){const original=rows.find(r=>r.id===carry);if(original){nextMode='edit';record=original;}}
        if(nextMode==='new'&&!mayOperate('schedule.create')||nextMode==='revision'&&!mayOperate('schedule.revise'))return;
        form.querySelectorAll('[data-permission-preserved]').forEach(node=>node.remove());
        form.querySelectorAll('input,select,textarea').forEach(control=>{control.disabled=false;control.readOnly=false;});
        form.reset();
        clearErrors();
        field('bookingId').value=booking?.id??'';
        form.querySelector('[data-release-booked]').hidden=!booking||!mayOperate('schedule.edit');
        for(const option of form.querySelectorAll('[data-booking-disabled]')){option.disabled=false;delete option.dataset.bookingDisabled;}
        mode = nextMode; form.dataset.scheduleMode=nextMode; applyPlanChange=false;
        if(record)activeRecord = record;else if(nextMode==='new')activeRecord=undefined;
        revisionOnly.hidden = nextMode !== 'revision';
        sourcePreview.hidden = nextMode !== 'revision';
        field('promotionStatus').disabled = false;
        promotionHelp.textContent = '';
        updateCategoryOptions();

        if(record){form.dataset.collaborationResource=`schedule:${record.id}`;form.dataset.collaborationLabel=record.contentName;}else{delete form.dataset.collaborationResource;delete form.dataset.collaborationLabel;}
        if (nextMode === 'new') {
          title.textContent = '新做帖';
          context.textContent = '新建内容';
          version.textContent = 'V0';
          submitButton.textContent = '保存新做帖';
          field('promotionStatus').value = 'none';
          field('isPromoted').checked = false;
        } else if (nextMode === 'edit') {
          title.textContent = '编辑排期';
          context.textContent = '排期详情';
          version.textContent = `V${record.versionNumber}`;
          submitButton.textContent = '保存排期';
          setRecordValues(record);
          field('recordId').value = record.id;
        } else {
          title.textContent = '创建改帖';
          context.textContent = '创建改帖';
          version.textContent = `V${record.versionNumber} → V${record.nextVersionNumber}`;
          submitButton.textContent = `创建 V${record.nextVersionNumber}`;
          setRecordValues(record);
          field('sourceScheduleId').value = record.id;
          field('plannedPublishAt').value = '';
          field('promotionStatus').value = 'pending';
          field('promotionStatus').disabled = true;
          promotionHelp.textContent = '改帖将以“待推广”开始。';
          const closing = record.promotionStatus === 'testing' ? '测试淘汰' : record.promotionStatus === 'scaling' ? '放量淘汰' : '保持当前状态';
          sourcePreview.replaceChildren();
          const sourceTitle = document.createElement('strong');
          const sourceStatus = document.createElement('span');
          sourceTitle.textContent = `来源 V${record.versionNumber} · ${record.contentName}`;
          sourceStatus.textContent = `保存后来源版本：${closing}`;
          sourcePreview.append(sourceTitle, sourceStatus);
        }
        dependencyFields.open=false;
        dependencyFields.querySelector('.dependency-follow-up').open=false;
        const canEditDependency=nextMode!=='edit'||mayOperate('schedule.edit');
        dependencyFields.hidden=!canEditDependency;
        dependencyFields.querySelectorAll('input,textarea').forEach(control=>control.disabled=!canEditDependency);
        if(nextMode==='revision'){field('dependencyRevision').value='0';field('dependencyNote').value='';}
        for(const [name] of dependencyPairs)configureDateTime(field(name),{value:nextMode==='edit'?field(name).value:'',disabled:!canEditDependency,readOnly:false});
        loadSupplements(nextMode==='edit'?record.dependencySupplements??[]:[],canEditDependency);
        configureDateTime(field('plannedPublishAt'),{value:field('plannedPublishAt').value,readOnly:false});
        if(selectedDate)configureDateTime(field('plannedPublishAt'),{value:`${selectedDate}T${field('plannedPublishAt').value.split('T')[1]||'09:00'}`});
        field('expectedPlanRevision').value = record?.planRevision ?? '';field('expectedWriteVersion').value=record?.writeVersion??'';
        const planReason = document.querySelector('[data-plan-change-reason]');
        planReason.hidden = true; field('planChangeReason').required = false;
        updatePromotionPreview();
        if(nextMode==='edit'){
          const overdue=!record.actualPublishAt&&Date.now()-new Date(`${record.plannedPublishAt}:00+08:00`).getTime()>=delayThresholdMs;
          configureDateTime(field('plannedPublishAt'),{readOnly:!mayOperate(overdue?'schedule.overdueReschedule':'schedule.reschedule')});
          if(!mayOperate('schedule.edit'))for(const name of ['contentName','subjectId','categoryId','projectDocUrl','isPromoted','syncToMoments','contentRole','operationType','reviewDueOn','reviewDay7','reviewDay15']){
            const control=field(name);
            if(control.tagName==='SELECT'||control.type==='checkbox'){
              control.disabled=true;if(control.type!=='checkbox'||control.checked){const preserved=document.createElement('input');preserved.type='hidden';preserved.name=name;preserved.value=control.type==='checkbox'?'on':control.value;preserved.dataset.permissionPreserved='';form.append(preserved);}
            }else control.readOnly=true;
          }
        }
        if(booking){
          field('contentName').value=booking.title;
          field('contentName').readOnly=true;
          title.textContent='补全排期';
        }
        formChanges.capture();
        showView('form');document.dispatchEvent(new CustomEvent('business:schedule-form-opened',{detail:{mode:nextMode,record,selectedDate,booking}}));
        if(booking){
          for(const key of ['subjectId','categoryId'])for(const opt of field(key).options)if(!opt.selected&&!opt.disabled){opt.disabled=true;opt.dataset.bookingDisabled='';}
          field('plannedPublishDate').readOnly=true;
          field('plannedPublishTime')?.focus({preventScroll:true});
        }else field('contentName').focus({preventScroll:true});
      };
      const switchMonthlyOriginal = async event => {
        const detail=event.detail,original=rows.find(row=>row.id===detail.scheduleId);if(!original)return;
        const hasNewPostInput=field('contentName').value.trim()||field('contentRole').value||field('projectDocUrl').value.trim()||field('syncToMoments').checked||form.dataset.operationTouched==='true';
        if(dirty&&hasNewPostInput&&!await window.businessConfirm('将切换到原帖改期，当前新建输入尚未保存。',{title:'使用遗留排期',confirmLabel:'切换原排期',cancelLabel:'继续新建'})){detail.cancel();return;}
        const chosenTime=mode==='new'&&dirty?field('plannedPublishAt').value:'';
        dirty=false;document.documentElement.dataset.unsaved='false';await openForm('edit',original,detail.date);
        if(chosenTime)configureDateTime(field('plannedPublishAt'),{value:detail.date+'T'+chosenTime.split('T')[1]});form.dispatchEvent(new Event('input',{bubbles:true}));
      };
      document.addEventListener('business:monthly-schedule-switch',switchMonthlyOriginal,{signal:pageLife.signal});
      document.addEventListener('astro:before-swap',()=>document.removeEventListener('business:monthly-schedule-switch',switchMonthlyOriginal),{once:true});
      const closeForm = event => {void (event?.currentTarget.closest('header')?closePanel():returnToDetail());};
      document.addEventListener('business:convert-booking',event=>void openForm('new',undefined,event.detail.publishOn,event.detail),{signal:pageLife.signal});
      document.querySelector('[data-open-new]')?.addEventListener('click', () => openForm('new'));
      function bindRange(){
        for(const node of document.querySelectorAll('[data-calendar-day],[data-inspect-id],[data-calendar-new]')){
          if(node.dataset.scheduleBound)continue;node.dataset.scheduleBound='true';if(node.hasAttribute('data-inspect-id')){node.setAttribute('aria-haspopup','dialog');if(!node.hasAttribute('aria-expanded'))node.setAttribute('aria-expanded','false');}
          node.addEventListener('click',event=>{
            if(event.target.closest('[data-open-booking]'))return;
            if(node.hasAttribute('data-calendar-day')&&node.closest('[data-booking-month]')){
              if(!event.target.closest('button,a'))node.querySelector('[data-book-day]')?.click();
              return;
            }
            const target=event.target.closest('[data-inspect-id],[data-calendar-new]');
            if(target&&target!==node)return;
            if(node.hasAttribute('data-inspect-id')){event.stopPropagation();openInspector(rows.find(row=>row.id===node.dataset.inspectId));}
            else if(node.hasAttribute('data-calendar-new')){event.stopPropagation();void openForm('new',undefined,node.dataset.calendarNew);}
            else if(!event.target.closest('button,a')&&(mayOperate('schedule.create')||document.querySelector('[data-monthly-plan-pool]')?.dataset.scheduleId))void openForm('new',undefined,node.dataset.calendarDay);
          });
          if(node.hasAttribute('data-inspect-id'))node.addEventListener('keydown',event=>{if(event.target===node&&['Enter',' '].includes(event.key)){event.preventDefault();openInspector(rows.find(row=>row.id===node.dataset.inspectId));}});
        }
      }
      bindRange();
      document.querySelectorAll('[data-close]').forEach(button=>button.addEventListener('click',closeForm));
      for(const disclosure of [moreOperations,cancelDisclosure]){
        disclosure.querySelector(':scope > summary').addEventListener('click',event=>{
          if(cancellingSchedule)event.preventDefault();
        });
      }
      collapseCancel.addEventListener('click',()=>{
        cancelDisclosure.open=false;
        cancelDisclosure.querySelector(':scope > summary').focus({preventScroll:true});
      });
      cancelReason.addEventListener('input',()=>{
        if(cancelReason.value.trim())cancelReason.removeAttribute('aria-invalid');
        cancelError.textContent='';
      });
      function setCancellationBusy(busy){
        cancelReason.disabled=busy;
        collapseCancel.disabled=busy;
        confirmCancel.disabled=busy;
        confirmCancel.textContent=busy?'正在取消…':'确认取消';
      }
      cancelForm.addEventListener('submit',async event=>{
        event.preventDefault();
        const record=activeRecord;
        if(!record||record.actualPublishAt||moreOperations.hidden||cancellingSchedule||savedTarget)return;
        const reason=cancelReason.value.trim();
        if(!reason){
          cancelReason.setAttribute('aria-invalid','true');
          cancelError.textContent='请填写取消排期的原因。';
          cancelReason.focus();
          return;
        }
        const write=beginWrite(confirmCancel,'取消');
        setCancellationBusy(true);
        cancellingSchedule=true;
        cancelError.textContent='';
        try {
          const response=await fetch('/api/operations-content/'+record.id,{
            method:'DELETE',
            headers:{Accept:'application/json','Content-Type':'application/json'},
            body:JSON.stringify({reason}),
          });
          const result=await response.json();
          if(response.ok){
            cancellingSchedule=false;
            moreOperations.dataset.businessEligible='false';
            moreOperations.hidden=true;
            write.saved(response.status===202?'已提交':'已取消');
            await finishSaved({id:null,cancelled:true,pending:response.status===202,month:record.plannedPublishAt.slice(0,7)});
            return;
          }
          cancelError.textContent=result.message??'取消排期失败，请重试。';
        } catch {
          cancelError.textContent=saveResultUnknownMessage;
        } finally {
          cancellingSchedule=false;
          write.finish();
          setCancellationBusy(false);
        }
      });
      const publicationControl = (name) => publicationForm.elements.namedItem(name);
      const publicationStatus = document.querySelector('[data-publication-status]');
      const publicationMessage = document.querySelector('[data-publication-message]');
      const updatePublicationStatus = () => {
        const planned = publicationControl('plannedPublishAt').value;
        const actual = publicationControl('actualPublishAt').value;
        const delayed = Boolean(planned && actual) && new Date(`${actual}:00+08:00`).getTime() - new Date(`${planned}:00+08:00`).getTime() >= delayThresholdMs;
        publicationStatus.value = actual ? delayed ? '延期发布' : '按时发布' : '待登记';
        publicationStatus.className = `status-preview ${delayed ? 'completion-delayed' : ''}`;
      };
      const updatePublicationFields = () => {
        const requiresMomentsConfirmation=Boolean(activeRecord?.syncToMoments&&!activeRecord?.actualPublishAt);
        const moments=publicationForm.querySelector('[data-publication-moments]');moments.hidden=!requiresMomentsConfirmation;
        for(const name of ['momentsSentConfirmed','momentsRequestSentConfirmed']){const control=publicationControl(name);control.disabled=!requiresMomentsConfirmation;control.required=requiresMomentsConfirmation;}
        if(!requiresMomentsConfirmation||publicationControl('momentsSentConfirmed').checked&&publicationControl('momentsRequestSentConfirmed').checked)publicationForm.querySelector('[data-publication-moments-error]').textContent='';
        const correcting=Boolean(activeRecord?.actualPublishAt)&&mayOperate('schedule.correctPublication')&&publicationControl('correctTime').checked;
        const actual=publicationControl('actualPublishAt');configureDateTime(actual,{disabled:Boolean(activeRecord?.actualPublishAt)&&!correcting,required:!activeRecord?.actualPublishAt||correcting});
        const keepEmpty=Boolean(activeRecord?.allowEmptyPublicationLink)&&actual.value<'2026-10-17T00:00';
        publicationControl('publicationUrl').required=!keepEmpty;
        document.querySelector('[data-publication-link-required]').hidden=keepEmpty;
        publicationControl('projectDocUrl').required=!activeRecord?.actualPublishAt;
        document.querySelector('[data-publication-doc-required]').hidden=Boolean(activeRecord?.actualPublishAt);
        document.querySelector('[data-time-correction]').hidden=!correcting;
        publicationControl('correctionReason').disabled=!correcting;publicationControl('correctionReason').required=correcting;
        document.querySelector('[data-correction-toggle]').hidden=!activeRecord?.actualPublishAt||!mayOperate('schedule.correctPublication');
        updatePublicationStatus();
      };
      const openPublication = async (record) => {
        if(savedTarget){await finishSaved(savedTarget,true);if(savedTarget)return;}record=rows.find(row=>row.id===record?.id)??record;if (!record||!await mayLeavePanel()) return;
        result.hidden=true;
        activeRecord=record;publicationForm.dataset.collaborationResource=`schedule:${record.id}`;publicationForm.dataset.collaborationLabel=record.contentName;publicationForm.reset();publicationDirty=false;publicationForm.querySelector('[type=submit]').textContent='保存发布登记';publicationForm.querySelector('[data-publication-moments-error]').textContent='';
        publicationControl('publicationUrl').setCustomValidity('');
        document.querySelector('[data-publication-link-preview]').textContent='';
        publicationMessage.textContent='';document.querySelectorAll('[data-publication-error]').forEach(node=>node.textContent='');
        document.querySelector('#publication-title').textContent=record.actualPublishAt?'查看／编辑发布登记':'发布登记';
        document.querySelector('[data-publication-planned]').textContent=`应发 ${record.plannedDisplay}`;
        publicationControl('plannedPublishAt').value=record.plannedPublishAt;
        configureDateTime(publicationControl('actualPublishAt'),{value:record.actualPublishAt||''});
        publicationControl('projectDocUrl').value=record.projectDocUrl||'';publicationControl('publicationUrl').value=record.publicationUrl||'';
        publicationControl('expectedWriteVersion').value=record.writeVersion;publicationControl('expectedPlanRevision').value=record.planRevision;publicationControl('expectedPublicationRevision').value=record.publicationRevision;
        resetPublicationNote(publicationForm,record.isPromoted&&record.workType==='revision'&&!record.actualPublishAt);
        updatePublicationFields();publicationChanges.capture();showView('publication');
        publicationControl(record.actualPublishAt?'publicationUrl':'actualPublishDate').focus({preventScroll:true});
        document.dispatchEvent(new CustomEvent('business:publication-opened',{detail:record}));
      };
      const refreshReclaimed=event=>event.detail.waitUntil((async()=>{
        if(event.target!==form&&event.target!==publicationForm)return;
        const response=await fetch(location.href,{cache:'no-store',headers:{Accept:'text/html'}});if(!response.ok)throw new Error('读取最新排期失败，请重试。');
        const fresh=new DOMParser().parseFromString(await response.text(),'text/html');const record=JSON.parse(fresh.querySelector('[data-schedule-records]').textContent).find(row=>row.id===activeRecord?.id);if(!record)throw new Error('记录已变化，请重新打开。');
        if((dirty||publicationDirty)&&(record.planRevision!==activeRecord.planRevision||record.publicationRevision!==activeRecord.publicationRevision))throw new Error('排期已有新的保存内容，当前输入已保留。请核对后重新打开该记录。');
        Object.assign(activeRecord,record);if(event.target===form&&!dirty){setRecordValues(activeRecord);for(const [name] of dependencyPairs)configureDateTime(field(name),{value:field(name).value});loadSupplements(activeRecord.dependencySupplements??[],mayOperate('schedule.edit'));}
        if(event.target===publicationForm&&!publicationDirty){publicationControl('expectedPlanRevision').value=record.planRevision;publicationControl('expectedPublicationRevision').value=record.publicationRevision;publicationControl('publicationUrl').value=record.publicationUrl||'';configureDateTime(publicationControl('actualPublishAt'),{value:record.actualPublishAt||''});publicationControl('projectDocUrl').value=record.projectDocUrl||'';updatePublicationFields();}
      })());
      form.addEventListener('business:edit-reclaimed',refreshReclaimed);publicationForm.addEventListener('business:edit-reclaimed',refreshReclaimed);
      inspectorPublication?.addEventListener('click', () => openPublication(activeRecord));
      document.querySelectorAll('[data-close-publication]').forEach(button=>button.addEventListener('click',event=>{void (event.currentTarget.closest('header')?closePanel():returnToDetail());}));
      publicationForm.addEventListener('input',()=>{updatePublicationFields();updatePublicationNote(publicationForm);});
      publicationControl('correctTime').addEventListener('change',updatePublicationFields);
      publicationForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        if(savedTarget)return;
        publicationMessage.textContent='';
        const submit = publicationForm.querySelector('button[type="submit"]');
        const write = beginWrite(submit);
        submit.disabled = true;
        const body = new FormData(publicationForm);
        publicationForm.querySelector('.sheet-body').inert=true;
        try {
          let response = await fetch(`/api/operations-content/${activeRecord.id}/publication`, { method: 'PATCH', body, headers: { Accept: 'application/json' } });
          let result = await response.json();
          if (response.status === 409 && result.resetRequired) {
            const impact = result.impact ?? {};
            if (await window.businessConfirm(`更正实发时间会重置 ${impact.startPlans ?? 0} 个首次待定安排、${impact.campaigns ?? 0} 个推广活动和 ${impact.dailyMetrics ?? 0} 条日度指标。原记录归档保留，相关日期将重新开放补录。`,{title:'确认历史影响',confirmLabel:'确认更正'})) {
              body.set('confirmPromotionReset', '1');
              response = await fetch(`/api/operations-content/${activeRecord.id}/publication`, { method: 'PATCH', body, headers: { Accept: 'application/json' } });
              result = await response.json();
            }
          }
          if (response.ok) {write.saved(response.status===202?'已提交':'已保存');await finishSaved({id:activeRecord.id,month:(publicationControl('actualPublishAt').value||activeRecord.actualPublishAt||activeRecord.plannedPublishAt).slice(0,7),publication:true,pending:response.status===202});return;}
          publicationForm.querySelector('.sheet-body').inert=false;
          if(response.status>=500)submit.textContent='重新保存';
          publicationMessage.textContent = result.message || '保存失败，输入已保留。';
          if(result.code==='NOTE_ID_CHANGED')document.dispatchEvent(new Event('business:publication-note-refresh'));
          for (const [name, errors] of Object.entries(result.fields ?? {})) {
            const error = publicationForm.querySelector(`[data-publication-error="${name}"]`);
            if (error) error.textContent = errors[0] ?? '';
          }
          const firstError=Object.keys(result.fields??{})[0];
          if(firstError)publicationForm.elements.namedItem(firstError)?.focus?.();
        } catch { publicationMessage.textContent = saveResultUnknownMessage; }
        finally {
          write.finish();
          submit.disabled = !!savedTarget;
          publicationForm.querySelector('.sheet-body').inert=!!savedTarget;
        }
      });
      inspectorEdit?.addEventListener('click', () => openForm('edit', activeRecord));
      inspectorRevise?.addEventListener('click', () => openForm('revision', activeRecord));
      form.addEventListener('input', () => {
        updatePromotionPreview();
      });
      field('subjectId').addEventListener('change', () => updateCategoryOptions());
      let applyPlanChange = false;
      const formSubmitLabel=()=>mode==='new'?'保存新做帖':mode==='revision'?`创建 V${activeRecord?.nextVersionNumber}`:'保存排期';
      form.addEventListener('input',()=>{applyPlanChange=false;submitButton.textContent=formSubmitLabel();});
      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        if(savedTarget||form.hidden)return;
        clearErrors();

        for(const [name,label] of dependencyPairs){
          const group=field(name).closest('[data-datetime-field]');
          const date=group.querySelector('[data-datetime-date]'),time=group.querySelector('[data-datetime-time]');
          if(date.disabled||Boolean(date.value)===Boolean(time.value))continue;
          form.querySelector('[data-schedule-dependency-fields]').open=true;
          message.textContent=`请填好${label}的日期和时间。`;
          (date.value?time:date).focus();
          return;
        }
        const changedFields=formChanges.changedFields();
        const dependencyOnly=mode==='edit'&&changedFields.length>0&&changedFields.every(name=>name.startsWith('dependency'));
        if(dependencyOnly){
          const invalid=[...dependencyFields.querySelectorAll('input,textarea')].find(control=>!control.checkValidity());
          if(invalid){dependencyFields.open=true;invalid.reportValidity();return;}
        }else if(!form.reportValidity())return;
        submitButton.disabled = true;
        const write=beginWrite(submitButton,applyPlanChange?'提交':mode==='revision'?'创建':'保存');
        form.querySelector('.sheet-body').inert=true;
        if (mode === 'revision') field('promotionStatus').disabled = false;
        const body = new FormData(form);
        if(dependencyOnly){
          for(const key of [...body.keys()])if(!key.startsWith('dependency')&&key!=='expectedWriteVersion')body.delete(key);
          body.set('action','dependency');
        }
        if (mode === 'revision') field('promotionStatus').disabled = true;
        const applicationSubmission = mode === 'edit' && actorRole === 'employee' && applyPlanChange;
        if(applicationSubmission){body.set('reason',field('planChangeReason').value);}
        const endpoint = applicationSubmission ? `/api/operations-content/${activeRecord.id}/change-requests` : mode === 'edit'
          ? `/api/operations-content/${activeRecord.id}`
          : mode === 'revision'
            ? `/api/operations-content/versions/${activeRecord.versionId}/revisions`
            : '/api/operations-content';
        try {
          let response = await fetch(endpoint, {
            method: applicationSubmission ? 'POST' : mode === 'edit' ? 'PATCH' : 'POST',
            body,
            headers: { Accept: 'application/json' },
          });
          let result = await response.json();
          if (response.status === 409 && result.resetRequired) {
            const impact = result.impact ?? {};
            const confirmed = await window.businessConfirm(
              result.preserveHistory
                ? `改为非推广会结束仍开放的推广阶段。${impact.campaigns ?? 0} 个推广活动和 ${impact.dailyMetrics ?? 0} 条日度数据都会保留，转为持续复盘，按需添加截止日期，已有非推广结果保留。确定继续吗？`
                : `修改实发日期会归档 ${impact.campaigns ?? 0} 个推广活动和 ${impact.dailyMetrics ?? 0} 条日度数据，并重置 ${impact.startPlans ?? 0} 个首次待定安排。确定继续吗？`,
              {title:'确认历史影响',confirmLabel:'确认更正'},
            );
            if (confirmed) {
              body.set('confirmPromotionReset', '1');
              response = await fetch(endpoint, {
                method: 'PATCH',
                body,
                headers: { Accept: 'application/json' },
              });
              result = await response.json();
            }
          }
          if(response.status===202){write.saved('已提交');await finishSaved({id:activeRecord?.id,month:field('plannedPublishAt').value.slice(0,7),pending:true});return;}
          if (result.approvalRequired) { applyPlanChange=true;message.textContent=result.message;return; }
          if (response.ok && applicationSubmission) {
            applyPlanChange=false;
            configureDateTime(field('plannedPublishAt'),{value:activeRecord.plannedPublishAt});
            body.set('plannedPublishAt',activeRecord.plannedPublishAt);body.delete('reason');body.delete('planChangeReason');
            response=await fetch(`/api/operations-content/${activeRecord.id}`,{method:'PATCH',body,headers:{Accept:'application/json'}});
            result=await response.json();
            if(!response.ok){message.textContent='改期申请已提交，其他修改尚未保存：'+(result.message??'请重试。');return;}
          }
          if (response.ok) {write.saved(applicationSubmission?'已提交':'已保存');await finishSaved({pending:applicationSubmission,id:result.id??activeRecord?.id,month:field('plannedPublishAt').value.slice(0,7)});return;}
          form.querySelector('.sheet-body').inert=false;
          if(result.code==='MONTHLY_PLAN_SOURCE_REQUIRED')form.dispatchEvent(new Event('business:monthly-source-required'));
          if(result.code==='SCHEDULE_REASON_REQUIRED'){form.dataset.reasonRequired='true';document.querySelector('[data-schedule-change-reason]').hidden=false;field('changeReason').required=true;field('changeReason').focus();}
          message.textContent = result.message ?? '保存失败，请重试。';
          for (const [name, errors] of Object.entries(result.fields ?? {})) {
            const error = form.querySelector(`[data-error="${name}"]`);
            const control = form.elements.namedItem(name);
            if (error) error.textContent = errors[0] ?? '';
            if (control instanceof HTMLElement) control.setAttribute('aria-invalid', 'true');
          }
          form.querySelector('[aria-invalid="true"]')?.focus();
        } catch {
          message.textContent = saveResultUnknownMessage;
        } finally {
          write.finish();
          form.querySelector('.sheet-body').inert=!!savedTarget;
          submitButton.disabled = !!savedTarget;
          submitButton.textContent = applyPlanChange ? '提交改期申请' : formSubmitLabel();
        }
      });
      document.addEventListener('business:publication-context',event=>{
        const data=event.detail,record=rows.find(row=>row.id===data.schedule.id);if(!record||isView('publication'))return;
        const asInput=value=>value?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value)).replace(' ','T'):'';
        record.publicationRevision=data.schedule.publicationRevision;record.publicationUrl=data.schedule.publicationUrl;
        record.planRevision=data.schedule.planRevision;record.plannedPublishAt=asInput(data.schedule.plannedPublishAt);record.plannedDisplay=window.businessDateTime(data.schedule.plannedPublishAt);
        record.publicationState=data.publicationState;record.publicationLabel=data.publicationLabel;
        record.requiresPlanApproval=data.requiresPlanApproval;record.delayThresholdHours=data.schedule.delayThresholdHours;record.completionState=data.completionState;record.completionLabel=data.completionLabel;record.delayLabel=data.delayLabel;
        record.actualPublishAt=asInput(data.schedule.actualPublishAt);record.allowEmptyPublicationLink=data.allowEmptyPublicationLink;
        record.actualDisplay=data.schedule.actualPublishAt?window.businessDateTime(data.schedule.actualPublishAt):'—';
        if(activeRecord?.id===record.id){if(record.actualPublishAt&&moreOperations.dataset.businessEligible==='true')resetCancellation();setCancellationEligibility(record);inspectorRevise.dataset.businessEligible=String(canCreateRevision(record));applyBusinessPermissions(inspector);setInspectorText('[data-inspector-planned]',record.plannedDisplay);setInspectorText('[data-inspector-actual]',record.actualDisplay);setInspectorCompletion(record);inspectorPublication.textContent=record.actualPublishAt?'查看／编辑发布登记':'发布登记';}
      },{signal:pageLife.signal});
      document.addEventListener('business:schedule-execution-saved',event=>{
        if(!activeRecord||event.detail.id!==activeRecord.id)return;
        if(event.detail.preserveInputs)void refreshRange().then(()=>{const next=rows.find(r=>r.id===activeRecord.id);if(next)Object.assign(activeRecord,next);}).catch(()=>{result.hidden=false;resultText.textContent='已保存，列表更新失败。请稍后更新核对清单。';retry.hidden=true;});
        else void finishSaved({id:activeRecord.id,month:activeRecord.plannedPublishAt.slice(0,7),pending:event.detail.pending});
      },{signal:pageLife.signal});
      placement=initializePlacement({rows,signal:pageLife.signal,canLeave:mayLeavePanel,
        show:record=>{activeRecord=record;result.hidden=true;showView('placement');},
        cancel:returnToDetail,close:closePanel,
        saved:async(id)=>{try{await refreshRange();if(controller.selected===id&&['detail','placement'].includes(sheet.dataset.view)){const record=rows.find(row=>row.id===id);if(record)fillInspector(record);}return true;}catch{return false;}},
      });
      const initialRecord = rows.find(row => row.id === (requestedRow || location.hash.slice(1)));
      if (initialRecord) {
        const query=new URL(location.href).searchParams;
        if(query.get('view')!=='promotion'&&!['overdue','approvals'].includes(query.get('status'))&&scheduleDisplayMonth(initialRecord)!==selectedMonth){
          const target=new URL(monthHref(scheduleDisplayMonth(initialRecord),initialRecord.id),location.href);
          if(query.get('editReview')==='1')target.searchParams.set('editReview','1');
          location.replace(target);
          return;
        }
        openInspector(initialRecord);
        if(query.get('editReview')==='1'&&mayOperate('schedule.edit')){
          requestAnimationFrame(()=>{if(pageLife.signal.aborted)return;void openForm('edit',initialRecord).then(()=>{
            const control=field('finalReviewOn');
            if(control&&!control.disabled)control.focus();
          });});
        }
      }
    
}
initialize();document.addEventListener('astro:page-load',initialize);
