import csv, random, datetime as dt
random.seed(42)
T=dt.datetime
def jira(d):  # Jira CSV style: 10/Dec/26 8:30 AM
    return d.strftime('%d/%b/%y %I:%M %p').replace(' 0',' ').lstrip('0') if d else ''
fac={'Chile':['Facilitador Chile 1','Facilitador Chile 2'],'Bogotá':['Facilitador Bogotá 1','Facilitador Bogotá 2'],'Medellín':['Facilitador Medellín 1','Facilitador Medellín 2']}
agenda={'Chile':'Facilitador Chile 2','Bogotá':'Líder del equipo','Medellín':'Coordinadora Medellín'}
fronts=[('Cliente Transporte','Chile','IMP-7',['Estación Norte','Terminal Sur','Centro Intermodal'],0.9),
        ('Cliente Energía','Medellín','IMP-1',['Sede Central'],0.15),('Cliente Seguros','Bogotá','IMP-4',['Sede Occidente'],0.12),
        ('Cliente Justicia','Medellín','IMP-5',['Sede Centro'],0.1)]
days=[T(2026,12,10)+dt.timedelta(days=i) for i in range(15)]
checkpoints=[T(2026,12,14,9),T(2026,12,17,9),T(2026,12,21,9),T(2026,12,24,9)]
sess=[];k=100
for d in days:
    for name,city,parent,sites,rate in fronts:
        n=0
        if name=='Cliente Transporte': n=random.choice([2,3,3,4]) if d.weekday()<6 else random.choice([1,2])
        elif d.weekday()<5 and random.random()<rate: n=1
        for j in range(n):
            k+=1; site=random.choice(sites); h=random.choice([8,9,10,14,15,16]); start=d.replace(hour=h,minute=random.choice([0,30]))
            created=start-dt.timedelta(days=random.choice([1,2,3]),hours=random.randint(1,6))
            s=dict(key=f'IMP-{k}',name=name,city=city,parent=parent,site=site,start=start,created=created,assignee=random.choice(fac[city]),labels=[],motivo='',link='',dup=False,no_hour=False)
            r=random.random()
            if r<0.07: s['fate']='cancel'
            elif r<0.13: s['fate']='reprog'
            else: s['fate']='ok'
            if random.random()<0.04: s['labels'].append('no-programada'); s['created']=start+dt.timedelta(hours=random.randint(2,10))
            if random.random()<0.03: s['no_hour']=True
            s['realizada']=start+dt.timedelta(hours=random.choice([2,3,4]))
            lag=random.choices([random.uniform(3,20),random.uniform(24,40),random.uniform(48,70)],[0.8,0.15,0.05])[0]
            if random.random()<0.06: s['labels'].append('excepcion-conectividad'); lag=random.uniform(26,34)
            s['tab']=s['realizada']+dt.timedelta(hours=lag)
            s['corr']=None
            if random.random()<0.1:
                s['corr']=s['tab']+dt.timedelta(hours=random.uniform(4,20)); s['tab2']=s['corr']+dt.timedelta(hours=random.uniform(5,30))
                s['motivo']=random.choice(['Enlace lleva al archivo equivocado','Archivo sin codificación','Carpeta con permisos abiertos','Faltan filas de la sesión'])
            base=s.get('tab2') or s['tab']
            s['val']=base+dt.timedelta(hours=random.uniform(3,30))
            s['link']=f'https://drive.google.com/drive/folders/FICTICIO_{k}'
            if s['fate']=='cancel': s['motivo']=random.choice(['Cliente canceló por operación de fin de año','Cierre de la sede','Sin participantes disponibles']); s['cancel_t']=created+dt.timedelta(hours=random.randint(6,30))
            if s['fate']=='reprog': s['motivo']=random.choice(['Cliente movió la fecha','Cambio de turno en la estación']); s['reprog_t']=created+dt.timedelta(hours=random.randint(4,20))
            sess.append(s)
# duplicates
for s in random.sample([x for x in sess if x['fate']=='ok'],2):
    k+=1; d=dict(s); d['key']=f'IMP-{k}'; d['labels']=['duplicada']; d['dup']=True; d['created']=s['created']+dt.timedelta(minutes=20); sess.append(d)
# overdue: realized on 22/Dec, still not tabulated in the 24/Dec export (> 24 h).
# Fixed values, no random calls, so every other row stays identical.
# Created on 21/Dec 10:00 AM, after the 21/Dec checkpoint, so the 14, 17 and 21 exports do not change.
k+=1; st=T(2026,12,22,14,0)
sess.append(dict(key=f'IMP-{k}',name='Cliente Transporte',city='Chile',parent='IMP-7',site='Estación Norte',start=st,created=T(2026,12,21,10,0),
                 assignee='Facilitador Chile 1',labels=[],motivo='',link=f'https://drive.google.com/drive/folders/FICTICIO_{k}',dup=False,no_hour=False,
                 fate='ok',realizada=st+dt.timedelta(hours=3),tab=T(2026,12,28,10,0),corr=None,val=T(2026,12,29,10,0)))
def snapshot(cp):
    rows=[]
    for s in sess:
        if s['created']>cp: continue
        st='Programada'; upd=s['created']; hr=ht=hv=None; motivo=''; link=''; labels=list(s['labels'])
        if s['dup']:
            st='Cancelada'; motivo='Tarjeta duplicada'; upd=s['created']+dt.timedelta(hours=3)
        elif s['fate']=='cancel' and s['cancel_t']<=cp: st='Cancelada'; motivo=s['motivo']; upd=s['cancel_t']
        elif s['fate']=='reprog' and s['reprog_t']<=cp and s['start']>cp: st='Reprogramada'; motivo=s['motivo']; upd=s['reprog_t']
        else:
            if s['fate']=='reprog' and s['reprog_t']<=cp: motivo=s['motivo']
            if s['realizada']<=cp: st='Realizada'; hr=s['realizada']; upd=hr
            if s['tab']<=cp: st='Tabulada'; ht=s['tab']; link=s['link']; upd=ht
            if s['corr'] and s['corr']<=cp: st='En corrección'; motivo=s['motivo']; upd=s['corr']
            if s.get('tab2') and s['tab2']<=cp: st='Tabulada'; ht=s['tab2']; upd=ht
            if s['val']<=cp and st=='Tabulada': st='Validada'; hv=s['val']; upd=hv
        fecha='' if s['no_hour'] else jira(s['start'])
        if s['no_hour']: fecha=s['start'].strftime('%d/%b/%y').lstrip('0')
        lab=labels+['','']
        rows.append([f"{s['name']} – {s['site']} – {s['start']:%Y-%m-%d} – S{s['key'][4:]}",s['key'],s['key'][4:]*1,'Sesión',st,s['assignee'],agenda[s['city']],jira(s['created']),jira(upd),s['parent'],fecha,jira(hr),jira(ht),jira(hv),link,motivo,lab[0],lab[1]])
    # informes
    inf=[('Informe Cierre 2026 – Cliente Seguros Bogotá','IMP-201','IMP-4','Analista Bogotá'),('Informe Cierre 2026 – Cliente Energía Medellín','IMP-202','IMP-1','Líder del equipo'),('Informe Cierre 2026 – Cliente Justicia Medellín','IMP-203','IMP-5','Analista Bogotá'),('Informe Mensual Diciembre – Cliente Transporte','IMP-204','IMP-7','Líder del equipo')]
    prog={0:'Por iniciar',1:'En análisis',2:'En análisis',3:'En revisión'}
    for i,(t,key,par,who) in enumerate(inf):
        st=prog[checkpoints.index(cp)] if i<3 else ('Entregado' if cp>=T(2026,12,18,9) else 'En análisis')
        rows.append([t,key,key[4:],'Informe',st,who,'Líder del equipo',jira(T(2026,12,9,15)),jira(cp-dt.timedelta(hours=random.randint(1,30))),par,'','','','','','','',''])
    return rows
hdr=['Summary','Issue key','Issue id','Issue Type','Status','Assignee','Reporter','Created','Updated','Parent','Custom field (Fecha de sesión)','Custom field (Hora realizada)','Custom field (Hora tabulación)','Custom field (Hora validación)','Custom field (Enlace datos Drive)','Custom field (Motivo del cambio)','Labels','Labels']
for cp in checkpoints:
    with open(f'datos_ficticios/jira_export_{cp:%Y-%m-%d}.csv','w',newline='',encoding='utf-8') as f:
        w=csv.writer(f); w.writerow(hdr); w.writerows(snapshot(cp))
with open('datos_ficticios/whatsapp_seguimiento.csv','w',newline='',encoding='utf-8') as f:
    w=csv.writer(f); w.writerow(['semana_inicio','mensajes_seguimiento','nota'])
    w.writerows([['2026-11-30',14,'Línea base (antes del piloto)'],['2026-12-07',13,'Semana previa al piloto'],['2026-12-14',9,''],['2026-12-21',6,'']])
roles=['Líder del equipo','Coordinadora Medellín','Analista Bogotá','Soporte de implementación','Facilitador Bogotá 1','Facilitador Bogotá 2','Facilitador Medellín 1','Facilitador Medellín 2','Facilitador Chile 1','Facilitador Chile 2']
with open('datos_ficticios/sus_respuestas.csv','w',newline='',encoding='utf-8') as f:
    w=csv.writer(f); w.writerow(['dia','persona','rol']+[f'q{i}' for i in range(1,11)])
    for dia in (7,14):
        for p in roles:
            rol='Facilitador' if p.startswith('Facilitador') else p
            good=random.random()<(0.6 if dia==7 else 0.75)
            ans=[(random.choice([4,5]) if good else random.choice([2,3,4])) if i%2==1 else (random.choice([1,2]) if good else random.choice([2,3,4])) for i in range(1,11)]
            w.writerow([dia,p,rol]+ans)
with open('datos_ficticios/horas_mantenimiento.csv','w',newline='',encoding='utf-8') as f:
    w=csv.writer(f); w.writerow(['semana_inicio','rol','horas'])
    for wk,mult in (('2026-12-14',1.0),('2026-12-21',0.8)):
        for rol,h in (('Líder del equipo',6),('Coordinadora Medellín',2),('Coordinación Chile',4),('Analista Bogotá',3),('Soporte de implementación',10)):
            w.writerow([wk,rol,round(h*mult+random.uniform(-0.5,0.5),1)])
print(len(sess))
