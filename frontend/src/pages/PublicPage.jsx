import { useState, useEffect, useRef } from 'react';
import { getServices, getVehicleTypes, createPublicBooking } from '../api';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

const TZ = 'America/Argentina/Buenos_Aires';

// Vehicle types with price multipliers (used internally for pricing)
const VEHICLE_TYPES = [
  { id: 'auto', nombre: 'Auto', multiplicadorPrecio: 1 },
  { id: 'suv', nombre: 'SUV / Camioneta', multiplicadorPrecio: 1.25 },
  { id: 'pickup', nombre: 'Pickup / Utilitario', multiplicadorPrecio: 1.4 },
];

// Services organized by category
const SERVICE_CATEGORIES = {
  detail: {
    nombre: 'Detail',
    servicios: [
      { id: 'revision-completa', nombre: 'Revisión completa', duracionMin: 60, precioBase: 25000 },
      { id: 'tratamiento-acrilico', nombre: 'Tratamiento acrílico', duracionMin: 240, precioBase: 330000 },
      { id: 'limpieza-interior', nombre: 'Limpieza de interior', duracionMin: 180, precioBase: 180000 },
      { id: 'abrillantado', nombre: 'Abrillantado', duracionMin: 180, precioBase: 160000 },
      { id: 'lavado-preventa', nombre: 'Lavado de preventa', duracionMin: 120, precioBase: 330000 },
      { id: 'restauracion-opticas', nombre: 'Restauración de ópticas', duracionMin: 60, precioBase: 45000 },
      { id: 'limpieza-motor', nombre: 'Limpieza de motor', duracionMin: 60, precioBase: 50000 },
      { id: 'lavado-premium-camioneta', nombre: 'Lavado premium camioneta', duracionMin: 120, precioBase: 80000 },
      { id: 'tratamiento-ceramico', nombre: 'Tratamiento cerámico', duracionMin: null, dias: 2, precioBase: 380000, modoReserva: 'ingreso' },
    ],
  },
  mecanica: {
    nombre: 'Mecánica ligera',
    servicios: [
      { id: 'montaje-discos-pastillas-traseras', nombre: 'MO Montaje Discos + Pastillas Traseras', duracionMin: 90, precioBase: 100000 },
      { id: 'cambio-bujias', nombre: 'MO Cambio de bujías', duracionMin: 60, precioBase: 25000 },
      { id: 'rotula-suspension', nombre: 'MO Rótula de suspensión', duracionMin: 90, precioBase: 40000 },
      { id: 'pastillas-traseras', nombre: 'MO Pastillas traseras', duracionMin: 60, precioBase: 80000 },
      { id: 'pastillas-delanteras', nombre: 'MO Pastillas delanteras', duracionMin: 60, precioBase: 50000 },
      { id: 'montaje-discos-pastillas-delanteras', nombre: 'MO Montaje Discos + Pastillas Delanteras', duracionMin: 90, precioBase: 75000 },
      { id: 'amortiguadores-traseros', nombre: 'MO Amortiguadores traseros', duracionMin: 120, precioBase: 80000 },
      { id: 'amortiguadores-delanteros', nombre: 'MO Amortiguadores delanteros', duracionMin: 120, precioBase: 110000 },
      { id: 'amortiguador-cazoleta', nombre: 'MO Amortiguador / Cazoleta', duracionMin: 90, precioBase: 65000 },
      { id: 'montaje-parrilla-suspension', nombre: 'MO Montaje parrilla de suspensión', duracionMin: 120, precioBase: 80000 },
      { id: 'cambio-bieleta-extremo', nombre: 'MO Cambio Bieleta / Extremo', duracionMin: 60, precioBase: 35000 },
    ],
  },
};

const ALL_SERVICES = [
  ...SERVICE_CATEGORIES.detail.servicios.map(s => ({ ...s, categoria: 'detail' })),
  ...SERVICE_CATEGORIES.mecanica.servicios.map(s => ({ ...s, categoria: 'mecanica' })),
];

// Trabajos data from JSON
const TRABAJOS = [
  {
    id: 'pulido-pickup-negra',
    titulo: 'Pulido en pickup negra',
    categoria: 'detailing',
    servicioId: 'abrillantado',
    vehiculo: 'Pickup',
    duracion: '6 h',
    fotoAntes: '/trabajo-pulido-antes.jpg',
    fotoDespues: '/trabajo-pulido-despues.jpg',
    fotosExtra: [],
  },
  {
    id: 'ceramico-suv-gris',
    titulo: 'Cerámico en SUV gris',
    categoria: 'detailing',
    servicioId: 'tratamiento-ceramico',
    vehiculo: 'SUV',
    duracion: '2 días',
    fotoAntes: '/trabajo-ceramico-antes.jpg',
    fotoDespues: '/trabajo-ceramico-despues.jpg',
    fotosExtra: [],
  },
  {
    id: 'lavado-auto-azul',
    titulo: 'Lavado detallado de auto azul',
    categoria: 'detailing',
    servicioId: 'lavado-preventa',
    vehiculo: 'Auto',
    duracion: '1 h 30',
    fotoAntes: '/trabajo-lavado-antes.jpg',
    fotoDespues: '/trabajo-lavado-despues.jpg',
    fotosExtra: [],
  },
  {
    id: 'interior-completo-suv',
    titulo: 'Interior completo',
    categoria: 'detailing',
    servicioId: 'limpieza-interior',
    vehiculo: 'SUV',
    duracion: '3 h',
    fotoAntes: '/trabajo-interior-antes.jpg',
    fotoDespues: '/trabajo-interior-despues.jpg',
    fotosExtra: [],
  },
  {
    id: 'aceite-filtros-auto',
    titulo: 'Cambio de aceite y filtros',
    categoria: 'mecanica-ligera',
    servicioId: 'montaje-discos-pastillas-traseras',
    vehiculo: 'Auto',
    duracion: '1 h',
    fotoAntes: '/trabajo-aceite-antes.jpg',
    fotoDespues: '/trabajo-aceite-despues.jpg',
    fotosExtra: [],
  },
  {
    id: 'frenos-pickup',
    titulo: 'Revisión de frenos',
    categoria: 'mecanica-ligera',
    servicioId: 'montaje-discos-pastillas-traseras',
    vehiculo: 'Pickup',
    duracion: '1 h',
    fotoAntes: '/trabajo-frenos-antes.jpg',
    fotoDespues: '/trabajo-frenos-despues.jpg',
    fotosExtra: [],
  },
];

const TRABAJO_FILTERS = [
  { id: 'todos', texto: 'Todos' },
  { id: 'detailing', texto: 'Detailing' },
  { id: 'mecanica-ligera', texto: 'Mecánica ligera' },
];

const FAQ = [
  { pregunta: '¿Cuánto dura el tratamiento cerámico?', respuesta: 'Con el debido cuidado entre 2 a 3 años.' },
  { pregunta: '¿Qué incluye un service?', respuesta: 'Revisión de tren delantero, control de pastillas de freno, control de fluidos (aceite, refrigerante, frenos, etc.)' },
  { pregunta: '¿Cómo se paga?', respuesta: '10% de descuento en efectivo y transferencia. 3 cuotas sin interés pagando con Visa o Mastercard los días miércoles, viernes y sábados.' },
];

const HOURS = [
  { dia: 'lunes', abre: '08:30', cierra: '18:30' },
  { dia: 'martes', abre: '08:30', cierra: '18:30' },
  { dia: 'miércoles', abre: '08:30', cierra: '18:30' },
  { dia: 'jueves', abre: '08:30', cierra: '18:30' },
  { dia: 'viernes', abre: '08:30', cierra: '18:30' },
  { dia: 'sábado', abre: null, cierra: null, soloConTurno: true },
  { dia: 'domingo', abre: null, cierra: null },
];

const WHATSAPP_NUMBER = '5491125060748';
const ADDRESS = 'Temperley, Avenida Almirante Brown 3715';

export function PublicPage() {
  const [selectedServiceId, setSelectedServiceId] = useState('revision-completa');
  const [selectedCategory, setSelectedCategory] = useState('detail');
  const [selectedDate, setSelectedDate] = useState('');
  const [slots, setSlots] = useState([]);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [darkMode, setDarkMode] = useState(false);
  const [baSliderPos, setBaSliderPos] = useState(50);
  const dlgRef = useRef(null);
  const expandedDlgRef = useRef(null);
  const baRef = useRef(null);

  // Trabajos state
  const [trabajoFilter, setTrabajoFilter] = useState('todos');
  const [trabajosVisibles, setTrabajosVisibles] = useState(4);
  const [expandedTrabajo, setExpandedTrabajo] = useState(null);
  const [expandedSliderPos, setExpandedSliderPos] = useState(50);

  const form = {
    fullName: '',
    phone: '',
    vehicleInfo: '',
    notes: '',
  };

  useEffect(() => {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    setDarkMode(prefersDark);
    document.documentElement.dataset.theme = prefersDark ? 'dark' : 'light';
  }, []);

  const toggleTheme = () => {
    const newMode = !darkMode;
    setDarkMode(newMode);
    document.documentElement.dataset.theme = newMode ? 'dark' : 'light';
  };

  const getService = (serviceId) => ALL_SERVICES.find(s => s.id === serviceId);

  const formatDuration = (serviceId) => {
    const s = getService(serviceId);
    if (!s) return '';
    if (s.duracionMin === null && s.dias) return `${s.dias} días (día de ingreso)`;
    if (!s.duracionMin) return 'Consultar';
    if (s.duracionMin < 60) return `${s.duracionMin} min`;
    const h = Math.floor(s.duracionMin / 60);
    const m = s.duracionMin % 60;
    return m ? `${h} h ${m} min` : `${h} h`;
  };

  const formatPrice = (serviceId) => {
    const s = getService(serviceId);
    if (!s) return '';
    return `$${s.precioBase.toLocaleString('es-AR')}`;
  };

  const isIngresoMode = (serviceId) => {
    const s = getService(serviceId);
    return s?.modoReserva === 'ingreso';
  };

  const generateSlots = () => {
    setSlots([]);
    setSelectedSlot('');
    setMessage('');

    if (!selectedDate) {
      setMessage('Elegí un día para ver los horarios.');
      return;
    }

    const day = new Date(selectedDate + 'T12:00').getDay();
    if (day === 0) {
      setMessage('Los domingos está cerrado. Elegí otro día.');
      return;
    }

    const s = getService(selectedServiceId);
    if (!s) return;

    const isIngreso = s.modoReserva === 'ingreso';

    if (isIngreso) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const selected = new Date(selectedDate + 'T12:00');
      selected.setHours(0, 0, 0, 0);
      
      if (selected < today) {
        setMessage('Elegí un día futuro.');
        return;
      }
      
      setSlots(['Día de ingreso']);
      setMessage('Elegí el día de ingreso');
      return;
    }

    const duration = s.duracionMin || 60;
    const close = day === 6 ? 780 : 1080;
    const open = day === 6 ? 540 : 510;
    const now = new Date();
    const list = [];

    for (let x = open; x + (duration || 60) <= close; x += 60) {
      const h = Math.floor(x / 60);
      const m = x % 60;
      const timeStr = `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
      const slotDate = new Date(selectedDate + 'T' + timeStr);
      if (slotDate > now) list.push(timeStr);
    }

    setSlots(list);
    setMessage(list.length ? 'Horarios disponibles' : 'No quedan horarios ese día. Probá con otro.');
  };

  useEffect(() => {
    generateSlots();
  }, [selectedDate, selectedServiceId]);

  // Sync main before/after slider
  useEffect(() => {
    if (baRef.current) {
      const dull = baRef.current.querySelector('.dull');
      if (dull) dull.style.clipPath = `inset(0 calc(100% - ${baSliderPos}%) 0 0)`;
    }
  }, [baSliderPos]);

  const pickSlot = (time) => {
    setSelectedSlot(time);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!selectedSlot) {
      setMessage('Falta elegir un horario.');
      return;
    }
    if (!form.fullName || !form.phone || !form.vehicleInfo) {
      setMessage('Completá todos los campos obligatorios.');
      return;
    }

    setLoading(true);
    setMessage('');

    try {
      const s = getService(selectedServiceId);
      const vehicleType = VEHICLE_TYPES[0];
      const isIngreso = s?.modoReserva === 'ingreso';
      
      let startsAt;
      if (isIngreso) {
        startsAt = new Date(selectedDate + 'T09:00');
      } else {
        startsAt = new Date(selectedDate + 'T' + selectedSlot);
      }

      await createPublicBooking({
        serviceId: selectedServiceId,
        vehicleTypeId: vehicleType.id,
        startsAt: startsAt.toISOString(),
        clientName: form.fullName,
        clientPhone: form.phone,
        vehicleInfo: form.vehicleInfo,
        notes: form.notes,
      });

      const dateStr = selectedDate.split('-').reverse().join('/');
      const timeStr = isIngreso ? '09:00 (día de ingreso)' : selectedSlot;
      setMessage(`Turno confirmado para ${form.fullName}: ${dateStr} a las ${timeStr}. Te contactaremos por WhatsApp.`);
      dlgRef.current?.close();
      Object.keys(form).forEach(k => form[k] = '');
      setSelectedSlot('');
    } catch (err) {
      if (err.response?.status === 409) {
        setMessage('Ese horario se ocupó, elegí otro.');
        generateSlots();
      } else {
        setMessage('Error al reservar. Por favor, intentá de nuevo.');
      }
    } finally {
      setLoading(false);
    }
  };

  const openDialog = () => {
    dlgRef.current?.showModal();
  };

  const minDate = new Date();
  minDate.setMinutes(minDate.getMinutes() - minDate.getTimezoneOffset());
  const minDateStr = minDate.toISOString().slice(0, 10);

  // Filter trabajos
  const filteredTrabajos = trabajoFilter === 'todos' 
    ? TRABAJOS 
    : TRABAJOS.filter(t => t.categoria === trabajoFilter);
  
  const visibleTrabajos = filteredTrabajos.slice(0, trabajosVisibles);
  const hasMoreTrabajos = filteredTrabajos.length > trabajosVisibles;

  const handleVerMas = () => {
    setTrabajosVisibles(prev => prev + 4);
  };

  const openExpanded = (trabajo) => {
    setExpandedTrabajo(trabajo);
    setExpandedSliderPos(50);
  };

  useEffect(() => {
    if (expandedTrabajo && expandedDlgRef.current) {
      expandedDlgRef.current.showModal();
    }
  }, [expandedTrabajo]);

  const closeExpanded = () => {
    expandedDlgRef.current?.close();
    setExpandedTrabajo(null);
  };

  const navExpanded = (dir) => {
    const idx = filteredTrabajos.findIndex(t => t.id === expandedTrabajo?.id);
    const newIdx = (idx + dir + filteredTrabajos.length) % filteredTrabajos.length;
    setExpandedTrabajo(filteredTrabajos[newIdx]);
    setExpandedSliderPos(50);
  };

  return (
    <>
      <header>
        <span>Ceravolo Detail</span>
        <div className="row" style={{ alignItems: 'center', gap: '12px' }}>
          <a href="#horarios">Horarios y ubicación</a>
          <button id="tm" onClick={toggleTheme} aria-label={darkMode ? 'Modo claro' : 'Modo oscuro'} style={{background:'none', border:'none', fontSize:'1.5rem', cursor:'pointer', padding:'4px'}}>
            {darkMode ? '☀️' : '🌙'}
          </button>
        </div>
      </header>

      <main>
        <h1>Detailing y mecánica ligera</h1>
        <p className="mut">Sacá tu turno online y dejá el vehículo en buenas manos.</p>

        {/* Before/After Slider - Fixed with state */}
        <div className="ba" id="ba" ref={baRef}>
          <div className="paint">
            <img 
              src="/foto-despues.jpg" 
              alt="Después" 
              style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'center',display:'block'}} 
              onError={(e) => { e.target.style.display = 'none'; }}
            />
          </div>
          <div className="dull">
            <img 
              src="/foto-antes.jpg" 
              alt="Antes" 
              style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'center',display:'block'}} 
              onError={(e) => { e.target.style.display = 'none'; }}
            />
          </div>
          <span style={{ left: '12px' }}>Antes</span>
          <span style={{ right: '12px' }}>Después</span>
          <input
            type="range"
            min="0"
            max="100"
            value={baSliderPos}
            onInput={(e) => setBaSliderPos(Number(e.target.value))}
            aria-label="Comparar antes y después"
          />
        </div>

        {/* Services Section */}
        <h2>Servicios</h2>

        {/* Category Tabs - Fixed width */}
        <div className="row" style={{marginBottom:'16px', gap:'8px'}}>
          <button
            className={selectedCategory === 'detail' ? 'main' : ''}
            onClick={() => { setSelectedCategory('detail'); setSelectedServiceId('revision-completa'); generateSlots(); }}
            style={{minWidth:'140px', flex:'1'}}
          >
            Detail
          </button>
          <button
            className={selectedCategory === 'mecanica' ? 'main' : ''}
            onClick={() => { setSelectedCategory('mecanica'); setSelectedServiceId('montaje-discos-pastillas-traseras'); generateSlots(); }}
            style={{minWidth:'140px', flex:'1'}}
          >
            Mecánica ligera
          </button>
        </div>

        {/* Services List */}
        <div id="list">
          {SERVICE_CATEGORIES[selectedCategory].servicios.map((s) => (
            <div key={s.id} className="srv">
              <div>
                <b>{s.nombre}</b>
                <br />
                <span style={{fontSize:'1.1rem', fontWeight:'600', color:'var(--ink)'}}>
                  {formatPrice(s.id)}
                </span>
                <br />
                <span className="mut" style={{fontSize:'0.85rem'}}>valor base de un auto</span>
              </div>
              <button
                onClick={() => { setSelectedServiceId(s.id); openDialog(); }}
              >
                Reservar
              </button>
            </div>
          ))}
        </div>

        {/* Promos Section - Fixed colors using CSS variables */}
        <h2>Promociones</h2>
        <div className="grid">
          <div className="promo-card promo-3cuotas">
            <b>3 cuotas sin interés</b>
            <br />
            <span style={{opacity:0.9}}>Miércoles, viernes y sábados con Visa/Mastercard</span>
          </div>
          <div className="promo-card promo-efectivo">
            <b>10% descuento</b>
            <br />
            <span style={{opacity:0.9}}>En efectivo y transferencia</span>
          </div>
        </div>

        {/* NUESTROS TRABAJOS - Full Implementation */}
        <h2>Nuestros trabajos</h2>
        
        {/* Filter Tabs */}
        <div className="row" style={{marginBottom:'16px', gap:'8px', flexWrap:'wrap'}}>
          {TRABAJO_FILTERS.map(f => (
            <button
              key={f.id}
              className={trabajoFilter === f.id ? 'main' : ''}
              onClick={() => { setTrabajoFilter(f.id); setTrabajosVisibles(4); }}
              style={{minWidth:'100px'}}
            >
              {f.texto}
            </button>
          ))}
        </div>

        {/* Trabajos Grid */}
        <div className="grid" style={{marginBottom:'16px'}}>
          {visibleTrabajos.map((trabajo, idx) => (
            <TrabajoCard
              key={trabajo.id}
              trabajo={trabajo}
              onExpand={openExpanded}
              onReservar={() => { setSelectedServiceId(trabajo.servicioId); openDialog(); }}
            />
          ))}
        </div>

        {/* Ver más button */}
        {hasMoreTrabajos && (
          <div style={{textAlign:'center', marginBottom:'32px'}}>
            <button className="main" onClick={handleVerMas} style={{width:'auto', minWidth:'200px'}}>
              Ver más trabajos
            </button>
          </div>
        )}

        {/* FAQ */}
        <h2>Preguntas frecuentes</h2>
        {FAQ.map((item, idx) => (
          <details key={idx}>
            <summary>{item.pregunta}</summary>
            <p className="mut">{item.respuesta}</p>
          </details>
        ))}

        {/* Horarios y ubicación */}
        <h2 id="horarios">Horarios y ubicación</h2>
        <table>
          <tbody>
            {HOURS.map((h, idx) => (
              <tr key={idx}>
                <td>{h.dia.charAt(0).toUpperCase() + h.dia.slice(1)}</td>
                <td>
                  {h.abre 
                    ? `${h.abre} a ${h.cierra}`
                    : (h.soloConTurno ? 'Solo con turno' : 'Cerrado')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="ph map">Mapa a completar</div>
        <p className="mut">
          {ADDRESS}. 
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(ADDRESS)}`} target="_blank" rel="noopener">
            Cómo llegar
          </a>
        </p>
      </main>

      {/* WhatsApp Float Button */}
      <a
        className="wa"
        href={`https://wa.me/${WHATSAPP_NUMBER}?text=Hola%2C%20quiero%20consultar%20por%20un%20servicio`}
        target="_blank"
        rel="noopener"
      >
        Consultar por WhatsApp
      </a>

      {/* Bottom Bar */}
      <div className="bar">
        <button className="main" onClick={openDialog}>Reservar turno</button>
      </div>

      {/* Booking Dialog */}
      <dialog id="dlg" ref={dlgRef}>
        <form id="f" onSubmit={handleSubmit}>
          <h2 style={{ margin: 0 }}>Reservar turno</h2>
          <label>
            Servicio
            <select id="s" value={selectedServiceId} onChange={(e) => { setSelectedServiceId(e.target.value); generateSlots(); }}>
              {ALL_SERVICES.map(s => (
                <option key={s.id} value={s.id}>
                  {s.nombre} - {formatPrice(s.id)}
                </option>
              ))}
            </select>
          </label>
          <label>
            Día
            <input
              type="date"
              id="d"
              value={selectedDate}
              onChange={(e) => { setSelectedDate(e.target.value); }}
              min={minDateStr}
              required
            />
          </label>
          <p id="msg" className="mut" aria-live="polite">{message}</p>
          <div className="row" id="slots">
            {slots.map(h => (
              <button
                key={h}
                type="button"
                aria-pressed={selectedSlot === h}
                onClick={() => pickSlot(h)}
                className={selectedSlot === h ? 'main' : ''}
              >
                {h}
              </button>
            ))}
          </div>
          <p className="mut" style={{fontSize:'0.9rem', textAlign:'center', marginTop:'8px', padding:'12px', background:'var(--card)', borderRadius:'8px', border:'1px solid var(--line)'}}>
            ⚠️ Importante: Debés asistir con el vehículo el día y horario seleccionado.
          </p>
          <label>
            Nombre
            <input
              value={form.fullName}
              onChange={(e) => form.fullName = e.target.value}
              required
            />
          </label>
          <label>
            WhatsApp
            <input
              type="tel"
              value={form.phone}
              onChange={(e) => form.phone = e.target.value}
              placeholder="+54 9 11 1234 5678"
              className="whatsApp-input"
              required
            />
          </label>
          <label>
            Marca y modelo
            <input
              value={form.vehicleInfo}
              onChange={(e) => form.vehicleInfo = e.target.value}
              placeholder="Ej: VW Gol 2018"
              required
            />
          </label>
          <label>
            ¿Qué le pasa al vehículo? (opcional)
            <textarea
              rows="3"
              value={form.notes}
              onChange={(e) => form.notes = e.target.value}
              placeholder="Ej.: hace un ruido al frenar"
            />
          </label>
          <div className="row" style={{ marginTop: '16px', justifyContent: 'flex-end' }}>
            <button type="submit" className="main" disabled={loading}>
              {loading ? 'Confirmando...' : 'Confirmar turno'}
            </button>
            <button type="button" onClick={() => dlgRef.current?.close()}>Cerrar</button>
          </div>
          <p id="ok" role="status"></p>
        </form>
      </dialog>

      {/* Expanded Trabajo Modal */}
      {expandedTrabajo && (
        <dialog className="expanded-modal" ref={expandedDlgRef} onClose={closeExpanded}>
          <div className="expanded-header">
            <h3>{expandedTrabajo.titulo}</h3>
            <button className="expanded-close" onClick={closeExpanded} aria-label="Cerrar">✕</button>
          </div>
          
          <div className="expanded-comparator">
            <div className="expanded-paint">
              <img src={expandedTrabajo.fotoDespues} alt="Después" style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'center'}} onError={(e)=>{e.target.style.display='none'}} />
            </div>
            <div className="expanded-dull" style={{clipPath:`inset(0 calc(100% - ${expandedSliderPos}%) 0 0)`}}>
              <img src={expandedTrabajo.fotoAntes} alt="Antes" style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'center'}} onError={(e)=>{e.target.style.display='none'}} />
            </div>
            <span className="expanded-label-antes">Antes</span>
            <span className="expanded-label-despues">Después</span>
            <input
              type="range"
              min="0"
              max="100"
              value={expandedSliderPos}
              onInput={(e) => setExpandedSliderPos(Number(e.target.value))}
              aria-label="Comparar antes y después"
            />
          </div>

          <div className="expanded-info">
            <p className="mut"><b>Vehículo:</b> {expandedTrabajo.vehiculo}</p>
          </div>

          <div className="expanded-actions">
            <button onClick={() => navExpanded(-1)} disabled={filteredTrabajos.length <= 1}>Anterior</button>
            <button onClick={closeExpanded}>Cerrar</button>
            <button onClick={() => navExpanded(1)} disabled={filteredTrabajos.length <= 1}>Siguiente</button>
            <button className="main" onClick={() => { closeExpanded(); setSelectedServiceId(expandedTrabajo.servicioId); openDialog(); }}>
              Reservar este servicio
            </button>
          </div>
        </dialog>
      )}
    </>
  );
}

// Trabajo Card Component
function TrabajoCard({ trabajo, onExpand, onReservar }) {
  const s = ALL_SERVICES.find(x => x.id === trabajo.servicioId);
  const price = s ? `$${s.precioBase.toLocaleString('es-AR')}` : '';
  
  return (
    <div className="trabajo-card">
      <div className="trabajo-comparator">
        <div className="trabajo-paint">
          <img src={trabajo.fotoDespues} alt="Después" style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'center'}} onError={(e)=>{e.target.style.display='none'}} />
        </div>
        <div className="trabajo-dull" style={{clipPath:'inset(0 50% 0 0)'}}>
          <img src={trabajo.fotoAntes} alt="Antes" style={{width:'100%',height:'100%',objectFit:'cover',objectPosition:'center'}} onError={(e)=>{e.target.style.display='none'}} />
        </div>
        <span className="trabajo-label-antes">Antes</span>
        <span className="trabajo-label-despues">Después</span>
      </div>
      <div className="trabajo-content">
        <h4>{trabajo.titulo}</h4>
        <p className="mut"><b>{trabajo.vehiculo}</b></p>
        <div className="trabajo-actions">
          <button className="main" onClick={(e)=>{e.stopPropagation(); onExpand(trabajo);}}>Ver grande</button>
          <button onClick={(e)=>{e.stopPropagation(); onReservar();}}>Reservar este servicio</button>
        </div>
        {price && <p className="trabajo-price">Desde {price}</p>}
      </div>
    </div>
  );
}