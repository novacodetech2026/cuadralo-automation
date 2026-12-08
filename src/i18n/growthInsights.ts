import type { AccountLanguage } from './account';

export interface GrowthInsightsDictionary {
  navLabel: string;
  title: string;
  subtitle: string;
  refreshBtn: string;
  refreshingBtn: string;
  lastUpdated: string;
  aiRefinedLabel: string;
  deterministicLabel: string;
  backToAccount: string;
  summaryActive: string;
  summaryImpact: string;
  summaryCompleted: string;
  summaryNoImpact: string;
  tabs: {
    active: string;
    history: string;
  };
  filters: {
    all: string;
    sales: string;
    inventory: string;
    profitability: string;
    expenses: string;
  };
  categories: {
    sales: string;
    inventory: string;
    profitability: string;
    expenses: string;
  };
  priorities: {
    high: string;
    medium: string;
    low: string;
  };
  statuses: {
    active: string;
    completed: string;
    dismissed: string;
  };
  card: {
    findingLabel: string;
    strategyLabel: string;
    impactLabel: string;
    exploreBtn: string;
    completeBtn: string;
    dismissBtn: string;
    reopenBtn: string;
    completedOn: string;
    dismissedOn: string;
  };
  feedback: {
    refreshed: string;
    completed: string;
    dismissed: string;
    reopened: string;
    cooldownNotice: string;
  };
  states: {
    loading: string;
    errorTitle: string;
    errorDesc: string;
    retryBtn: string;
    restrictedTitle: string;
    restrictedDesc: string;
    insufficientTitle: string;
    insufficientDesc: string;
    insufficientHintSales: string;
    insufficientHintProducts: string;
    insufficientHintExpenses: string;
    actionRecordSale: string;
    actionAddProduct: string;
    actionRecordExpense: string;
    emptyActiveTitle: string;
    emptyActiveDesc: string;
    emptyFilteredTitle: string;
    emptyFilteredDesc: string;
    clearFilterBtn: string;
    emptyHistoryTitle: string;
    emptyHistoryDesc: string;
    readOnlyNotice: string;
  };
  periods: {
    last30Days: string;
    last60Days: string;
    vsPrevious30Days: string;
  };
  engine: {
    salesDropTitle: string;
    salesDropFinding: string;
    salesDropStrategy: string;
    salesDropImpact: string;
    salesDropPrompt: string;

    salesMomentumTitle: string;
    salesMomentumFinding: string;
    salesMomentumStrategy: string;
    salesMomentumImpact: string;
    salesMomentumPrompt: string;

    lowMarginTitle: string;
    lowMarginFinding: string;
    lowMarginStrategy: string;
    lowMarginImpact: string;
    lowMarginPrompt: string;

    missingCostsTitle: string;
    missingCostsFinding: string;
    missingCostsStrategy: string;
    missingCostsPrompt: string;

    lowRotationTitle: string;
    lowRotationFinding: string;
    lowRotationStrategy: string;
    lowRotationImpact: string;
    lowRotationPrompt: string;

    expenseSpikeTitle: string;
    expenseSpikeFinding: string;
    expenseSpikeStrategy: string;
    expenseSpikeImpact: string;
    expenseSpikePrompt: string;

    expenseRatioTitle: string;
    expenseRatioFinding: string;
    expenseRatioStrategy: string;
    expenseRatioImpact: string;
    expenseRatioPrompt: string;

    crossSellPairTitle: string;
    crossSellPairFinding: string;
    crossSellPairStrategy: string;
    crossSellPairImpact: string;
    crossSellPairPrompt: string;

    crossSellAnchorTitle: string;
    crossSellAnchorFinding: string;
    crossSellAnchorStrategy: string;
    crossSellAnchorImpact: string;
    crossSellAnchorPrompt: string;

    restockTitle: string;
    restockOutOfStockFinding: string;
    restockLowCoverFinding: string;
    restockStrategy: string;
    restockImpact: string;
    restockPrompt: string;

    demandPeakTitle: string;
    demandPeakFinding: string;
    demandPeakStrategy: string;
    demandPeakImpact: string;
    demandPeakPrompt: string;

    lossVoidTitle: string;
    lossVoidFinding: string;
    lossVoidStrategy: string;
    lossVoidImpact: string;
    lossVoidPrompt: string;

    lossShrinkageTitle: string;
    lossShrinkageFinding: string;
    lossShrinkageStrategy: string;
    lossShrinkageImpact: string;
    lossShrinkagePrompt: string;

    lossDiscountTitle: string;
    lossDiscountFinding: string;
    lossDiscountStrategy: string;
    lossDiscountImpact: string;
    lossDiscountPrompt: string;
  };
}

const es: GrowthInsightsDictionary = {
  navLabel: 'Oportunidades de crecimiento',
  title: 'Oportunidades de crecimiento',
  subtitle: 'Estrategias accionables generadas a partir de tus ventas, inventario, márgenes y gastos reales.',
  refreshBtn: 'Actualizar análisis',
  refreshingBtn: 'Analizando...',
  lastUpdated: 'Actualizado {{time}}',
  aiRefinedLabel: 'Interpretado con Cuadralo AI',
  deterministicLabel: 'Análisis verificado sobre datos reales',
  backToAccount: 'Tu cuenta',
  summaryActive: 'Oportunidades activas',
  summaryImpact: 'Impacto potencial estimado',
  summaryCompleted: 'Estrategias completadas',
  summaryNoImpact: 'Sin monto estimable',
  tabs: {
    active: 'Activas',
    history: 'Historial',
  },
  filters: {
    all: 'Todas',
    sales: 'Ventas',
    inventory: 'Inventario',
    profitability: 'Rentabilidad',
    expenses: 'Gastos',
  },
  categories: {
    sales: 'Ventas',
    inventory: 'Inventario',
    profitability: 'Rentabilidad',
    expenses: 'Gastos',
  },
  priorities: {
    high: 'Prioridad alta',
    medium: 'Prioridad media',
    low: 'Prioridad baja',
  },
  statuses: {
    active: 'Activa',
    completed: 'Completada',
    dismissed: 'Descartada',
  },
  card: {
    findingLabel: 'Hallazgo respaldado por datos',
    strategyLabel: 'Estrategia recomendada',
    impactLabel: 'Impacto potencial',
    exploreBtn: 'Explorar estrategia',
    completeBtn: 'Completar',
    dismissBtn: 'Descartar',
    reopenBtn: 'Reactivar',
    completedOn: 'Completada {{date}}',
    dismissedOn: 'Descartada {{date}}',
  },
  feedback: {
    refreshed: 'Análisis de oportunidades actualizado.',
    completed: 'Estrategia marcada como completada.',
    dismissed: 'Recomendación movida al historial.',
    reopened: 'Oportunidad reactivada.',
    cooldownNotice: 'El análisis se actualizó recientemente. Mostrando los resultados almacenados.',
  },
  states: {
    loading: 'Analizando tus métricas reales de ventas, inventario y gastos...',
    errorTitle: 'No pudimos cargar las oportunidades de crecimiento',
    errorDesc: 'Verifica tu conexión e inténtalo nuevamente.',
    retryBtn: 'Reintentar',
    restrictedTitle: 'Acceso exclusivo para propietarios y administradores',
    restrictedDesc: 'Las oportunidades de crecimiento analizan márgenes, ventas totales y gastos del negocio. Solo propietarios y administradores pueden consultarlas.',
    insufficientTitle: 'Aún no hay suficientes datos para recomendar estrategias',
    insufficientDesc: 'Cuadralo Insights nunca inventa recomendaciones genéricas. Registra operaciones reales para detectar patrones de ventas, márgenes, rotación y gastos.',
    insufficientHintSales: 'Registra al menos 3 ventas completadas para analizar tendencias y ticket promedio.',
    insufficientHintProducts: 'Agrega productos con stock y costo para evaluar rotación y rentabilidad.',
    insufficientHintExpenses: 'Registra tus gastos operativos para detectar fugas y oportunidades de ahorro.',
    actionRecordSale: 'Registrar venta',
    actionAddProduct: 'Agregar producto',
    actionRecordExpense: 'Registrar gasto',
    emptyActiveTitle: 'Tu operación está al día',
    emptyActiveDesc: 'No hay alertas ni oportunidades pendientes en este momento. Vuelve a analizar cuando registres nuevas ventas o movimientos.',
    emptyFilteredTitle: 'Sin oportunidades en esta categoría',
    emptyFilteredDesc: 'No detectamos recomendaciones activas para el filtro seleccionado.',
    clearFilterBtn: 'Ver todas las categorías',
    emptyHistoryTitle: 'Todavía no tienes historial',
    emptyHistoryDesc: 'Aquí aparecerán las estrategias que marques como completadas o descartadas.',
    readOnlyNotice: 'Tu suscripción está en modo solo lectura. Puedes consultar las recomendaciones guardadas, pero actualizar o cambiar su estado requiere un plan activo.',
  },
  periods: {
    last30Days: 'Últimos 30 días',
    last60Days: 'Últimos 60 días',
    vsPrevious30Days: 'Últimos 30 días vs. 30 días previos',
  },
  engine: {
    salesDropTitle: 'Recupera la caída reciente de ingresos',
    salesDropFinding: 'Tus ingresos bajaron un {{dropPct}}% en los últimos 30 días ({{current}} vs. {{previous}} en el período anterior), con {{salesCount}} ventas completadas.',
    salesDropStrategy: 'Reactiva la demanda enfocando una campaña corta en tus productos más vendidos y revisa si hubo quiebres de stock o menos visitas en tus días clave.',
    salesDropImpact: 'Brecha de ingresos recuperable',
    salesDropPrompt: 'Ayúdame a diseñar un plan de acción para recuperar la caída de ingresos del {{dropPct}}% en los últimos 30 días ({{current}} frente a {{previous}}, con {{salesCount}} ventas). Sugiere tácticas concretas sin ejecutar cambios automáticos.',

    salesMomentumTitle: 'Capitaliza el impulso de tus productos líderes',
    salesMomentumFinding: 'Tus ingresos crecieron un {{growthPct}}% ({{current}} vs. {{previous}}) y {{product}} lideró la demanda con {{units}} unidades vendidas.',
    salesMomentumStrategy: 'Asegura inventario prioritario para {{product}} y úsalo como producto ancla en ofertas complementarias para elevar el ticket promedio ({{avgTicket}}).',
    salesMomentumImpact: 'Potencial incremental de ticket (+10%)',
    salesMomentumPrompt: 'Mis ingresos crecieron un {{growthPct}}% ({{current}} vs. {{previous}}) y {{product}} lideró con {{units}} unidades (ticket promedio {{avgTicket}}). Diseña una estrategia comercial para aprovechar este impulso sin ejecutar cambios automáticos.',

    lowMarginTitle: 'Optimiza el margen de {{product}}',
    lowMarginFinding: '{{product}} generó {{revenue}} ({{units}} uds), pero su margen bruto es de apenas {{marginPct}}% (precio {{price}} vs. costo {{cost}}).',
    lowMarginStrategy: 'Evalúa un ajuste gradual de precio hacia {{targetPrice}} o renegocia el costo con tu proveedor para acercar el margen al 28% sin frenar la rotación.',
    lowMarginImpact: 'Ganancia adicional estimada (30 días)',
    lowMarginPrompt: 'Analicemos la rentabilidad de "{{product}}": vendió {{units}} unidades por {{revenue}} con margen bruto de {{marginPct}}% (precio {{price}}, costo {{cost}}). Ayúdame a diseñar una estrategia de precio o negociación con proveedor sin modificar precios todavía.',

    missingCostsTitle: 'Registra el costo de tus productos más vendidos',
    missingCostsFinding: '{{count}} de tus productos con mayores ventas (incluyendo {{product}}) aún no tienen costo unitario registrado, impidiendo medir su margen real.',
    missingCostsStrategy: 'Agrega el costo de compra en estos productos clave para identificar cuáles realmente dejan utilidad neta y cuáles requieren ajuste de precio.',
    missingCostsPrompt: 'Tengo {{count}} productos líderes sin costo unitario registrado (como {{product}}). Explícame cómo priorizar el registro de costos y qué márgenes objetivo debería vigilar para mi negocio, sin hacer cambios todavía.',

    lowRotationTitle: 'Libera capital inmovilizado en inventario lento',
    lowRotationFinding: '{{count}} productos (encabezados por {{product}}) acumulan {{units}} unidades sin ventas en los últimos 30 días, reteniendo {{tiedCapital}} en inventario.',
    lowRotationStrategy: 'Crea paquetes promocionales combinando {{product}} con artículos de alta demanda o aplica una liquidación controlada por tiempo limitado para recuperar liquidez.',
    lowRotationImpact: 'Liquidez recuperable estimada',
    lowRotationPrompt: 'Tengo {{count}} productos con baja rotación (como {{product}}), sumando {{units}} unidades y {{tiedCapital}} inmovilizados en los últimos 30 días. Ayúdame a diseñar una estrategia de liquidación o combos sin ejecutar cambios automáticos.',

    expenseSpikeTitle: 'Controla el aumento de gastos en {{category}}',
    expenseSpikeFinding: 'El gasto en {{category}} subió un {{increasePct}}% en los últimos 30 días ({{current}} vs. {{previous}} en el período anterior).',
    expenseSpikeStrategy: 'Audita las facturas recientes de {{category}}, compara proveedores alternativos y establece un tope mensual para contener la desviación.',
    expenseSpikeImpact: 'Ahorro potencial si vuelves al promedio previo',
    expenseSpikePrompt: 'Mis gastos en "{{category}}" aumentaron un {{increasePct}}% en los últimos 30 días ({{current}} frente a {{previous}}). Ayúdame a analizar causas y proponer un plan de reducción de costos sin modificar registros.',

    expenseRatioTitle: 'Reduce la presión de gastos sobre tus ingresos',
    expenseRatioFinding: 'Tus gastos operativos ({{expenses}}) absorbieron el {{ratioPct}}% de tus ingresos netos ({{netRevenue}}) en los últimos 30 días, liderados por {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Prioriza recortes o renegociaciones en {{category}} y revisa gastos recurrentes prescindibles para mejorar tu balance operativo mensual.',
    expenseRatioImpact: 'Ahorro estimado al optimizar un 15%',
    expenseRatioPrompt: 'En los últimos 30 días mis gastos ({{expenses}}) representaron el {{ratioPct}}% de mis ingresos netos ({{netRevenue}}), concentrados en {{category}} ({{categoryAmount}}). Propón un plan práctico para mejorar el margen operativo sin ejecutar cambios.',

    crossSellPairTitle: 'Crea un combo con {{productA}} y {{productB}}',
    crossSellPairFinding: '{{productA}} y {{productB}} se vendieron juntos en {{pairCount}} tickets durante los últimos 60 días, mostrando afinidad real de compra.',
    crossSellPairStrategy: 'Ofrece un paquete conjunto con un beneficio moderado (5%–8%) en caja o exhibición conjunta para multiplicar las compras combinadas.',
    crossSellPairImpact: 'Ingreso adicional estimado en 30 días',
    crossSellPairPrompt: 'Detecté que "{{productA}}" y "{{productB}}" se compraron juntos {{pairCount}} veces en 60 días. Ayúdame a diseñar un combo rentable, precio sugerido y guion de venta para el equipo sin modificar el catálogo todavía.',

    crossSellAnchorTitle: 'Impulsa venta cruzada desde {{product}}',
    crossSellAnchorFinding: '{{product}} apareció en {{ordersCount}} ventas de los últimos 60 días, pero el {{soloPct}}% fueron tickets de un solo artículo.',
    crossSellAnchorStrategy: 'Define un producto complementario de menor precio para ofrecer en caja cada vez que un cliente compre {{product}} y aumentar el ticket promedio.',
    crossSellAnchorImpact: 'Ingreso incremental potencial (15% conversión)',
    crossSellAnchorPrompt: '"{{product}}" estuvo en {{ordersCount}} ventas en 60 días y el {{soloPct}}% fueron de un solo artículo. Sugiere qué productos de mi catálogo convienen como venta cruzada y cómo implementarlo sin hacer cambios automáticos.',

    restockTitle: 'Reabastece {{product}} antes de perder ventas',
    restockOutOfStockFinding: '{{product}} está agotado actualmente, pero registró una demanda de {{velocity}} uds/día ({{units}} uds en los últimos 30 días).',
    restockLowCoverFinding: '{{product}} solo tiene {{stock}} uds en stock (~{{daysLeft}} días de cobertura a un ritmo de {{velocity}} uds/día).',
    restockStrategy: 'Planifica una reposición prioritaria de al menos {{reorderQty}} unidades para cubrir las próximas 3 semanas de demanda y evitar ventas perdidas.',
    restockImpact: 'Ingresos en riesgo (próximos 14 días)',
    restockPrompt: '"{{product}}" tiene {{stock}} unidades en stock con una velocidad de venta de {{velocity}} unidades/día ({{units}} uds en 30 días). Ayúdame a calcular un plan de reabastecimiento estratégico (sugerido: {{reorderQty}} uds) sin ajustar inventario todavía.',

    demandPeakTitle: 'Aprovecha tu pico de demanda de los {{peakDay}}',
    demandPeakFinding: 'Los {{peakDay}} concentran {{peakAvg}} en ventas promedio por jornada ({{ratio}}× más que un día habitual), mientras los {{slowDay}} promedian {{slowAvg}}.',
    demandPeakStrategy: 'Refuerza stock y atención los {{peakDay}} para maximizar conversión, y prueba promociones dirigidas los {{slowDay}} para suavizar la semana.',
    demandPeakImpact: 'Ingreso extra al elevar los {{slowDay}} un 25%',
    demandPeakPrompt: 'En los últimos 60 días mis ventas pico ocurren los {{peakDay}} (promedio {{peakAvg}}) y el día más flojo es {{slowDay}} (promedio {{slowAvg}}). Diseña un plan operativo y promocional para aprovechar ambos días sin ejecutar cambios.',

    lossVoidTitle: 'Reduce la tasa de ventas anuladas',
    lossVoidFinding: 'Se anularon {{voidCount}} ventas ({{voidRatePct}}% del total) por un valor de {{voidTotal}} en los últimos 30 días.',
    lossVoidStrategy: 'Revisa los motivos recurrentes de anulación con tu equipo y refuerza la validación de precios y stock antes de cerrar el cobro.',
    lossVoidImpact: 'Valor total de ventas anuladas',
    lossVoidPrompt: 'En los últimos 30 días tuve {{voidCount}} ventas anuladas ({{voidRatePct}}% del total) por {{voidTotal}}. Ayúdame a identificar causas comunes y definir controles preventivos con el equipo sin alterar registros.',

    lossShrinkageTitle: 'Investiga salidas manuales y mermas de inventario',
    lossShrinkageFinding: 'Se registraron {{removalCount}} salidas manuales por {{units}} unidades (valor estimado {{lossValue}}), destacando {{product}}.',
    lossShrinkageStrategy: 'Implementa conteos cíclicos semanales en los productos con mayores ajustes y exige motivo documentado en cada merma o daño.',
    lossShrinkageImpact: 'Valor de inventario retirado',
    lossShrinkagePrompt: 'En los últimos 30 días hubo {{removalCount}} salidas manuales de inventario por {{units}} unidades (valor {{lossValue}}), destacando "{{product}}". Diseña un plan de prevención de pérdidas y conteo cíclico sin modificar stock.',

    lossDiscountTitle: 'Controla el impacto de los descuentos en tu margen',
    lossDiscountFinding: 'Los descuentos otorgados sumaron {{discountTotal}} en los últimos 30 días, equivalente al {{discountPct}}% de tus ventas brutas.',
    lossDiscountStrategy: 'Define reglas claras de descuento (por volumen o combos específicos) en lugar de rebajas discrecionales para proteger tu utilidad.',
    lossDiscountImpact: 'Descuentos otorgados en 30 días',
    lossDiscountPrompt: 'Otorgué {{discountTotal}} en descuentos en los últimos 30 días ({{discountPct}}% de ventas brutas). Ayúdame a crear una política de descuentos más rentable sin modificar configuraciones todavía.',
  },
};

const en: GrowthInsightsDictionary = {
  navLabel: 'Growth opportunities',
  title: 'Growth opportunities',
  subtitle: 'Actionable strategies grounded in your real sales, inventory, margins, and expenses.',
  refreshBtn: 'Refresh analysis',
  refreshingBtn: 'Analyzing...',
  lastUpdated: 'Updated {{time}}',
  aiRefinedLabel: 'Interpreted with Cuadralo AI',
  deterministicLabel: 'Verified analysis on real data',
  backToAccount: 'Your account',
  summaryActive: 'Active opportunities',
  summaryImpact: 'Estimated potential impact',
  summaryCompleted: 'Completed strategies',
  summaryNoImpact: 'No estimable amount',
  tabs: { active: 'Active', history: 'History' },
  filters: { all: 'All', sales: 'Sales', inventory: 'Inventory', profitability: 'Profitability', expenses: 'Expenses' },
  categories: { sales: 'Sales', inventory: 'Inventory', profitability: 'Profitability', expenses: 'Expenses' },
  priorities: { high: 'High priority', medium: 'Medium priority', low: 'Low priority' },
  statuses: { active: 'Active', completed: 'Completed', dismissed: 'Dismissed' },
  card: {
    findingLabel: 'Data-backed finding',
    strategyLabel: 'Recommended strategy',
    impactLabel: 'Potential impact',
    exploreBtn: 'Explore strategy',
    completeBtn: 'Complete',
    dismissBtn: 'Dismiss',
    reopenBtn: 'Reopen',
    completedOn: 'Completed {{date}}',
    dismissedOn: 'Dismissed {{date}}',
  },
  feedback: {
    refreshed: 'Growth analysis refreshed.',
    completed: 'Strategy marked as completed.',
    dismissed: 'Recommendation moved to history.',
    reopened: 'Opportunity reopened.',
    cooldownNotice: 'Analysis was refreshed recently. Showing cached insights.',
  },
  states: {
    loading: 'Analyzing your real sales, inventory, and expense metrics...',
    errorTitle: 'Could not load growth opportunities',
    errorDesc: 'Check your connection and try again.',
    retryBtn: 'Retry',
    restrictedTitle: 'Owners and admins only',
    restrictedDesc: 'Growth opportunities analyze business margins, total revenue, and expenses. Only owners and admins can access them.',
    insufficientTitle: 'Not enough data yet for tailored strategies',
    insufficientDesc: 'Cuadralo Insights never invents generic advice. Record real transactions so we can detect genuine sales, margin, turnover, and expense patterns.',
    insufficientHintSales: 'Record at least 3 completed sales to analyze trends and average ticket.',
    insufficientHintProducts: 'Add products with stock and unit cost to evaluate turnover and profitability.',
    insufficientHintExpenses: 'Log operating expenses to uncover cost spikes and savings opportunities.',
    actionRecordSale: 'Record sale',
    actionAddProduct: 'Add product',
    actionRecordExpense: 'Record expense',
    emptyActiveTitle: 'Everything looks on track',
    emptyActiveDesc: 'There are no pending growth alerts right now. Refresh again once new sales or inventory movements are logged.',
    emptyFilteredTitle: 'No opportunities in this category',
    emptyFilteredDesc: 'No active recommendations match the selected filter.',
    clearFilterBtn: 'Show all categories',
    emptyHistoryTitle: 'No history yet',
    emptyHistoryDesc: 'Strategies you mark as completed or dismissed will appear here.',
    readOnlyNotice: 'Your subscription is in read-only mode. You can review stored insights, while refreshing or updating statuses requires an active plan.',
  },
  periods: {
    last30Days: 'Last 30 days',
    last60Days: 'Last 60 days',
    vsPrevious30Days: 'Last 30 days vs. prior 30 days',
  },
  engine: {
    salesDropTitle: 'Recover recent revenue slowdown',
    salesDropFinding: 'Revenue declined by {{dropPct}}% over the last 30 days ({{current}} vs. {{previous}} in the prior period) across {{salesCount}} completed sales.',
    salesDropStrategy: 'Re-ignite demand with a focused promotion on your top-selling items and check for stockouts or slower foot traffic on peak days.',
    salesDropImpact: 'Recoverable revenue gap',
    salesDropPrompt: 'Help me build an action plan to recover a {{dropPct}}% revenue drop over the last 30 days ({{current}} vs. {{previous}}, {{salesCount}} sales). Provide concrete tactics without executing automatic changes.',

    salesMomentumTitle: 'Capitalize on momentum from top sellers',
    salesMomentumFinding: 'Revenue grew {{growthPct}}% ({{current}} vs. {{previous}}), led by {{product}} with {{units}} units sold.',
    salesMomentumStrategy: 'Prioritize replenishment for {{product}} and pair it with complementary add-ons to lift your average ticket ({{avgTicket}}).',
    salesMomentumImpact: 'Incremental ticket potential (+10%)',
    salesMomentumPrompt: 'Revenue grew {{growthPct}}% ({{current}} vs. {{previous}}) led by {{product}} ({{units}} units, avg ticket {{avgTicket}}). Build a commercial growth plan without executing automatic changes.',

    lowMarginTitle: 'Improve gross margin on {{product}}',
    lowMarginFinding: '{{product}} generated {{revenue}} ({{units}} units), yet gross margin is only {{marginPct}}% (price {{price}} vs. cost {{cost}}).',
    lowMarginStrategy: 'Evaluate a gradual price adjustment toward {{targetPrice}} or renegotiate supplier cost to approach a 28% healthy margin.',
    lowMarginImpact: 'Estimated extra profit (30 days)',
    lowMarginPrompt: 'Let us analyze profitability for "{{product}}": {{units}} units sold for {{revenue}} at {{marginPct}}% gross margin (price {{price}}, cost {{cost}}). Help me design a pricing or supplier plan without changing prices yet.',

    missingCostsTitle: 'Add unit costs to your top-selling products',
    missingCostsFinding: '{{count}} top-selling products (including {{product}}) have no recorded unit cost, leaving true profitability blind.',
    missingCostsStrategy: 'Enter purchase costs on these key items so you can separate truly profitable products from low-margin volume drivers.',
    missingCostsPrompt: 'I have {{count}} top products missing unit costs (such as {{product}}). Guide me on prioritizing cost entry and target margins without making changes yet.',

    lowRotationTitle: 'Unlock cash tied up in slow-moving stock',
    lowRotationFinding: '{{count}} products (led by {{product}}) hold {{units}} units with zero sales over the last 30 days, tying up {{tiedCapital}}.',
    lowRotationStrategy: 'Bundle {{product}} with fast movers or run a time-boxed clearance offer to convert idle inventory back into working capital.',
    lowRotationImpact: 'Estimated recoverable cash',
    lowRotationPrompt: 'I have {{count}} slow-moving items (led by {{product}}) totaling {{units}} units and {{tiedCapital}} tied up over 30 days. Design a bundle or clearance plan without executing automatic changes.',

    expenseSpikeTitle: 'Contain rising {{category}} expenses',
    expenseSpikeFinding: 'Spending on {{category}} rose {{increasePct}}% over the last 30 days ({{current}} vs. {{previous}} in the prior period).',
    expenseSpikeStrategy: 'Audit recent {{category}} bills, compare vendor quotes, and set a monthly spending cap to curb the overrun.',
    expenseSpikeImpact: 'Potential savings returning to prior level',
    expenseSpikePrompt: 'My "{{category}}" expenses rose {{increasePct}}% in the last 30 days ({{current}} vs. {{previous}}). Help me diagnose causes and design a cost-reduction plan without altering records.',

    expenseRatioTitle: 'Ease operating expense pressure on revenue',
    expenseRatioFinding: 'Operating expenses ({{expenses}}) consumed {{ratioPct}}% of net revenue ({{netRevenue}}) in the last 30 days, led by {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Target renegotiations in {{category}} and review discretionary recurring costs to strengthen monthly operating balance.',
    expenseRatioImpact: 'Estimated savings at 15% optimization',
    expenseRatioPrompt: 'Operating expenses ({{expenses}}) reached {{ratioPct}}% of net revenue ({{netRevenue}}) over 30 days, led by {{category}} ({{categoryAmount}}). Propose a practical margin-improvement plan without making changes.',

    crossSellPairTitle: 'Launch a bundle with {{productA}} and {{productB}}',
    crossSellPairFinding: '{{productA}} and {{productB}} were purchased together in {{pairCount}} orders over the last 60 days, showing proven basket affinity.',
    crossSellPairStrategy: 'Offer a paired bundle with a modest 5%–8% incentive at checkout or display them side by side to grow basket size.',
    crossSellPairImpact: 'Estimated 30-day incremental revenue',
    crossSellPairPrompt: '"{{productA}}" and "{{productB}}" were bought together {{pairCount}} times in 60 days. Help me structure a profitable bundle and checkout pitch without changing the catalog yet.',

    crossSellAnchorTitle: 'Drive cross-sell add-ons from {{product}}',
    crossSellAnchorFinding: '{{product}} appeared in {{ordersCount}} sales over the last 60 days, yet {{soloPct}}% were single-item baskets.',
    crossSellAnchorStrategy: 'Select a lower-priced companion item to suggest at checkout whenever a customer buys {{product}} to lift average order value.',
    crossSellAnchorImpact: 'Potential revenue lift (15% attach rate)',
    crossSellAnchorPrompt: '"{{product}}" appeared in {{ordersCount}} sales over 60 days and {{soloPct}}% were single-item orders. Suggest high-fit cross-sell companions from my catalog without executing automatic changes.',

    restockTitle: 'Restock {{product}} before losing sales',
    restockOutOfStockFinding: '{{product}} is currently out of stock despite selling {{velocity}} units/day ({{units}} units in the last 30 days).',
    restockLowCoverFinding: '{{product}} has only {{stock}} units left (~{{daysLeft}} days of cover at {{velocity}} units/day).',
    restockStrategy: 'Schedule a priority restock of at least {{reorderQty}} units to cover the next 3 weeks of demand and prevent lost revenue.',
    restockImpact: 'Revenue at risk (next 14 days)',
    restockPrompt: '"{{product}}" has {{stock}} units left at a sales velocity of {{velocity}} units/day ({{units}} units in 30 days). Help me build a replenishment plan (suggested: {{reorderQty}} units) without modifying stock yet.',

    demandPeakTitle: 'Maximize your {{peakDay}} demand peak',
    demandPeakFinding: '{{peakDay}} averages {{peakAvg}} in daily sales ({{ratio}}× a typical day), while {{slowDay}} averages {{slowAvg}}.',
    demandPeakStrategy: 'Prepare top-seller stock and staffing ahead of {{peakDay}}, and test targeted promos on {{slowDay}} to smooth weekly revenue.',
    demandPeakImpact: 'Extra monthly revenue lifting {{slowDay}} by 25%',
    demandPeakPrompt: 'Over 60 days my peak sales day is {{peakDay}} (avg {{peakAvg}}) and slowest is {{slowDay}} (avg {{slowAvg}}). Build an operational and promo plan for both days without executing changes.',

    lossVoidTitle: 'Lower your voided sales rate',
    lossVoidFinding: '{{voidCount}} sales ({{voidRatePct}}% of total) were voided for {{voidTotal}} over the last 30 days.',
    lossVoidStrategy: 'Review recurring void reasons with your team and verify cart items, pricing, and stock before finalizing checkout.',
    lossVoidImpact: 'Total voided sales value',
    lossVoidPrompt: 'I had {{voidCount}} voided sales ({{voidRatePct}}%) totaling {{voidTotal}} over 30 days. Help me diagnose causes and define checkout controls without altering records.',

    lossShrinkageTitle: 'Audit manual inventory removals and shrinkage',
    lossShrinkageFinding: '{{removalCount}} manual stock removals totaled {{units}} units (estimated value {{lossValue}}), led by {{product}}.',
    lossShrinkageStrategy: 'Run weekly cycle counts on frequently adjusted items and require documented reasons for damage or internal use.',
    lossShrinkageImpact: 'Removed inventory value',
    lossShrinkagePrompt: 'Over 30 days there were {{removalCount}} manual stock removals totaling {{units}} units (value {{lossValue}}), led by "{{product}}". Design a loss-prevention and cycle-count plan without modifying stock.',

    lossDiscountTitle: 'Protect margins from high discount erosion',
    lossDiscountFinding: 'Discounts totaled {{discountTotal}} over the last 30 days, equal to {{discountPct}}% of gross sales.',
    lossDiscountStrategy: 'Replace ad-hoc discounts with structured volume or bundle rules to preserve unit margins.',
    lossDiscountImpact: 'Discounts granted in 30 days',
    lossDiscountPrompt: 'Discounts reached {{discountTotal}} in the last 30 days ({{discountPct}}% of gross sales). Help me design a margin-safe discount policy without changing settings yet.',
  },
};

const pt: GrowthInsightsDictionary = {
  navLabel: 'Oportunidades de crescimento',
  title: 'Oportunidades de crescimento',
  subtitle: 'Estratégias práticas baseadas nas suas vendas, estoque, margens e despesas reais.',
  refreshBtn: 'Atualizar análise',
  refreshingBtn: 'Analisando...',
  lastUpdated: 'Atualizado {{time}}',
  aiRefinedLabel: 'Interpretado com Cuadralo AI',
  deterministicLabel: 'Análise verificada em dados reais',
  backToAccount: 'Sua conta',
  summaryActive: 'Oportunidades ativas',
  summaryImpact: 'Impacto potencial estimado',
  summaryCompleted: 'Estratégias concluídas',
  summaryNoImpact: 'Sem valor estimável',
  tabs: { active: 'Ativas', history: 'Histórico' },
  filters: { all: 'Todas', sales: 'Vendas', inventory: 'Estoque', profitability: 'Rentabilidade', expenses: 'Despesas' },
  categories: { sales: 'Vendas', inventory: 'Estoque', profitability: 'Rentabilidade', expenses: 'Despesas' },
  priorities: { high: 'Prioridade alta', medium: 'Prioridade média', low: 'Prioridade baixa' },
  statuses: { active: 'Ativa', completed: 'Concluída', dismissed: 'Descartada' },
  card: {
    findingLabel: 'Descoberta baseada em dados',
    strategyLabel: 'Estratégia recomendada',
    impactLabel: 'Impacto potencial',
    exploreBtn: 'Explorar estratégia',
    completeBtn: 'Concluir',
    dismissBtn: 'Descartar',
    reopenBtn: 'Reativar',
    completedOn: 'Concluída {{date}}',
    dismissedOn: 'Descartada {{date}}',
  },
  feedback: {
    refreshed: 'Análise de oportunidades atualizada.',
    completed: 'Estratégia marcada como concluída.',
    dismissed: 'Recomendação movida para o histórico.',
    reopened: 'Oportunidade reativada.',
    cooldownNotice: 'A análise foi atualizada recentemente. Exibindo resultados armazenados.',
  },
  states: {
    loading: 'Analisando suas métricas reais de vendas, estoque e despesas...',
    errorTitle: 'Não foi possível carregar as oportunidades de crescimento',
    errorDesc: 'Verifique sua conexão e tente novamente.',
    retryBtn: 'Tentar novamente',
    restrictedTitle: 'Acesso exclusivo para proprietários e administradores',
    restrictedDesc: 'As oportunidades de crescimento analisam margens, receita total e despesas. Apenas proprietários e administradores têm acesso.',
    insufficientTitle: 'Ainda não há dados suficientes para recomendar estratégias',
    insufficientDesc: 'O Cuadralo Insights nunca inventa recomendações genéricas. Registre operações reais para identificar padrões de vendas, margens, giro e despesas.',
    insufficientHintSales: 'Registre pelo menos 3 vendas concluídas para analisar tendências e ticket médio.',
    insufficientHintProducts: 'Adicione produtos com estoque e custo para avaliar giro e rentabilidade.',
    insufficientHintExpenses: 'Registre despesas operacionais para identificar oportunidades de economia.',
    actionRecordSale: 'Registrar venda',
    actionAddProduct: 'Adicionar produto',
    actionRecordExpense: 'Registrar despesa',
    emptyActiveTitle: 'Sua operação está em dia',
    emptyActiveDesc: 'Não há alertas ou oportunidades pendentes no momento. Atualize após novas vendas ou movimentações.',
    emptyFilteredTitle: 'Sem oportunidades nesta categoria',
    emptyFilteredDesc: 'Nenhuma recomendação ativa corresponde ao filtro selecionado.',
    clearFilterBtn: 'Ver todas as categorias',
    emptyHistoryTitle: 'Ainda não há histórico',
    emptyHistoryDesc: 'As estratégias marcadas como concluídas ou descartadas aparecerão aqui.',
    readOnlyNotice: 'Sua assinatura está em modo somente leitura. Você pode consultar as recomendações salvas, mas atualizar ou alterar status exige um plano ativo.',
  },
  periods: {
    last30Days: 'Últimos 30 dias',
    last60Days: 'Últimos 60 dias',
    vsPrevious30Days: 'Últimos 30 dias vs. 30 dias anteriores',
  },
  engine: {
    salesDropTitle: 'Recupere a queda recente de receita',
    salesDropFinding: 'Sua receita caiu {{dropPct}}% nos últimos 30 dias ({{current}} vs. {{previous}} no período anterior), com {{salesCount}} vendas.',
    salesDropStrategy: 'Reative a demanda com uma promoção focada nos itens mais vendidos e verifique rupturas de estoque em dias de pico.',
    salesDropImpact: 'Receita recuperável',
    salesDropPrompt: 'Ajude-me a criar um plano para recuperar a queda de {{dropPct}}% nas vendas dos últimos 30 dias ({{current}} vs. {{previous}}, {{salesCount}} vendas) sem executar alterações automáticas.',

    salesMomentumTitle: 'Aproveite o ritmo dos seus campeões de venda',
    salesMomentumFinding: 'Sua receita cresceu {{growthPct}}% ({{current}} vs. {{previous}}), liderada por {{product}} com {{units}} unidades vendidas.',
    salesMomentumStrategy: 'Garanta estoque prioritário para {{product}} e combine-o com itens complementares para elevar o ticket médio ({{avgTicket}}).',
    salesMomentumImpact: 'Potencial de aumento de ticket (+10%)',
    salesMomentumPrompt: 'Minha receita cresceu {{growthPct}}% ({{current}} vs. {{previous}}) liderada por {{product}} ({{units}} unidades, ticket médio {{avgTicket}}). Crie um plano comercial sem executar alterações automáticas.',

    lowMarginTitle: 'Melhore a margem de {{product}}',
    lowMarginFinding: '{{product}} gerou {{revenue}} ({{units}} un.), mas com margem bruta de apenas {{marginPct}}% (preço {{price}} vs. custo {{cost}}).',
    lowMarginStrategy: 'Avalie ajustar gradualmente o preço para {{targetPrice}} ou renegociar o custo com o fornecedor para se aproximar de 28% de margem.',
    lowMarginImpact: 'Lucro extra estimado (30 dias)',
    lowMarginPrompt: 'Analise a rentabilidade de "{{product}}": {{units}} unidades por {{revenue}} com margem de {{marginPct}}% (preço {{price}}, custo {{cost}}). Sugira ajustes sem alterar preços ainda.',

    missingCostsTitle: 'Cadastre o custo dos produtos mais vendidos',
    missingCostsFinding: '{{count}} produtos líderes de venda (incluindo {{product}}) ainda não têm custo unitário cadastrado.',
    missingCostsStrategy: 'Informe o custo de compra desses itens para medir o lucro real e priorizar os produtos mais rentáveis.',
    missingCostsPrompt: 'Tenho {{count}} produtos líderes sem custo cadastrado (como {{product}}). Explique como priorizar esse cadastro e definir margens-alvo sem fazer alterações ainda.',

    lowRotationTitle: 'Libere capital parado em estoque lento',
    lowRotationFinding: '{{count}} produtos (liderados por {{product}}) acumulam {{units}} unidades sem vendas há 30 dias, retendo {{tiedCapital}}.',
    lowRotationStrategy: 'Monte combos juntando {{product}} a itens de alto giro ou faça uma liquidação controlada para recuperar caixa.',
    lowRotationImpact: 'Liquidez recuperável estimada',
    lowRotationPrompt: 'Tenho {{count}} produtos parados (como {{product}}) com {{units}} unidades e {{tiedCapital}} retidos em 30 dias. Sugira uma estratégia de giro sem executar alterações automáticas.',

    expenseSpikeTitle: 'Contenha a alta de despesas em {{category}}',
    expenseSpikeFinding: 'Os gastos em {{category}} subiram {{increasePct}}% nos últimos 30 dias ({{current}} vs. {{previous}}).',
    expenseSpikeStrategy: 'Revise as contas recentes de {{category}}, compare fornecedores e defina um teto mensal para a categoria.',
    expenseSpikeImpact: 'Economia potencial ao voltar à média anterior',
    expenseSpikePrompt: 'Minhas despesas em "{{category}}" subiram {{increasePct}}% nos últimos 30 dias ({{current}} vs. {{previous}}). Ajude-me a reduzir custos sem alterar registros.',

    expenseRatioTitle: 'Reduza o peso das despesas sobre a receita',
    expenseRatioFinding: 'As despesas ({{expenses}}) consumiram {{ratioPct}}% da receita líquida ({{netRevenue}}) em 30 dias, lideradas por {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Renegocie itens de {{category}} e revise custos recorrentes para fortalecer o saldo operacional mensal.',
    expenseRatioImpact: 'Economia estimada otimizando 15%',
    expenseRatioPrompt: 'Minhas despesas ({{expenses}}) representaram {{ratioPct}}% da receita líquida ({{netRevenue}}) em 30 dias, com foco em {{category}} ({{categoryAmount}}). Proponha um plano de economia sem alterar dados.',

    crossSellPairTitle: 'Crie um combo com {{productA}} e {{productB}}',
    crossSellPairFinding: '{{productA}} e {{productB}} foram vendidos juntos em {{pairCount}} pedidos nos últimos 60 dias.',
    crossSellPairStrategy: 'Ofereça um combo com incentivo de 5%–8% no caixa ou destaque os dois juntos para aumentar o valor do pedido.',
    crossSellPairImpact: 'Receita adicional estimada (30 dias)',
    crossSellPairPrompt: '"{{productA}}" e "{{productB}}" foram comprados juntos {{pairCount}} vezes em 60 dias. Ajude-me a estruturar um combo rentável sem alterar o catálogo ainda.',

    crossSellAnchorTitle: 'Incentive venda cruzada a partir de {{product}}',
    crossSellAnchorFinding: '{{product}} apareceu em {{ordersCount}} vendas nos últimos 60 dias, mas {{soloPct}}% tiveram apenas um item.',
    crossSellAnchorStrategy: 'Defina um complemento de menor valor para sugerir no caixa sempre que o cliente comprar {{product}}.',
    crossSellAnchorImpact: 'Receita incremental potencial (15% conversão)',
    crossSellAnchorPrompt: '"{{product}}" esteve em {{ordersCount}} vendas em 60 dias e {{soloPct}}% foram de item único. Sugira produtos complementares do catálogo sem executar alterações.',

    restockTitle: 'Reponha {{product}} antes de perder vendas',
    restockOutOfStockFinding: '{{product}} está esgotado, apesar de girar {{velocity}} un./dia ({{units}} un. em 30 dias).',
    restockLowCoverFinding: '{{product}} tem apenas {{stock}} un. em estoque (~{{daysLeft}} dias de cobertura a {{velocity}} un./dia).',
    restockStrategy: 'Programe reposição prioritária de pelo menos {{reorderQty}} unidades para cobrir 3 semanas de demanda.',
    restockImpact: 'Receita em risco (próximos 14 dias)',
    restockPrompt: '"{{product}}" tem {{stock}} unidades em estoque com giro de {{velocity}} un./dia ({{units}} un. em 30 dias). Crie um plano de reposição (sugerido: {{reorderQty}} un.) sem ajustar estoque ainda.',

    demandPeakTitle: 'Aproveite o pico de demanda às {{peakDay}}',
    demandPeakFinding: '{{peakDay}} concentra média de {{peakAvg}} em vendas ({{ratio}}× um dia comum), enquanto {{slowDay}} registra média de {{slowAvg}}.',
    demandPeakStrategy: 'Reforce estoque e atendimento em {{peakDay}} e teste promoções direcionadas em {{slowDay}}.',
    demandPeakImpact: 'Receita extra elevando {{slowDay}} em 25%',
    demandPeakPrompt: 'Nos últimos 60 dias meu pico é {{peakDay}} (média {{peakAvg}}) e o dia mais fraco é {{slowDay}} (média {{slowAvg}}). Monte um plano operacional e promocional sem executar alterações.',

    lossVoidTitle: 'Reduza a taxa de vendas canceladas',
    lossVoidFinding: '{{voidCount}} vendas ({{voidRatePct}}% do total) foram anuladas, somando {{voidTotal}} nos últimos 30 dias.',
    lossVoidStrategy: 'Analise os motivos frequentes de anulação com a equipe e revise o carrinho antes de concluir o pagamento.',
    lossVoidImpact: 'Valor total de vendas anuladas',
    lossVoidPrompt: 'Tive {{voidCount}} vendas anuladas ({{voidRatePct}}%) somando {{voidTotal}} em 30 dias. Ajude-me a criar controles preventivos sem alterar registros.',

    lossShrinkageTitle: 'Investigue saídas manuais e perdas de estoque',
    lossShrinkageFinding: '{{removalCount}} saídas manuais somaram {{units}} unidades (valor estimado {{lossValue}}), com destaque para {{product}}.',
    lossShrinkageStrategy: 'Faça contagens cíclicas semanais nos itens mais ajustados e exija motivo documentado em cada baixa.',
    lossShrinkageImpact: 'Valor de estoque retirado',
    lossShrinkagePrompt: 'Houve {{removalCount}} saídas manuais de estoque somando {{units}} unidades ({{lossValue}}), lideradas por "{{product}}". Monte um plano de prevenção de perdas sem ajustar estoque.',

    lossDiscountTitle: 'Controle o impacto dos descontos na margem',
    lossDiscountFinding: 'Os descontos somaram {{discountTotal}} nos últimos 30 dias, equivalente a {{discountPct}}% das vendas brutas.',
    lossDiscountStrategy: 'Substitua descontos avulsos por regras claras de volume ou combos para proteger a margem.',
    lossDiscountImpact: 'Descontos concedidos em 30 dias',
    lossDiscountPrompt: 'Concedi {{discountTotal}} em descontos nos últimos 30 dias ({{discountPct}}% das vendas brutas). Ajude-me a definir uma política mais rentável sem alterar configurações.',
  },
};

const fr: GrowthInsightsDictionary = {
  navLabel: 'Opportunités de croissance',
  title: 'Opportunités de croissance',
  subtitle: 'Stratégies concrètes basées sur vos ventes, stocks, marges et dépenses réels.',
  refreshBtn: 'Actualiser l’analyse',
  refreshingBtn: 'Analyse en cours...',
  lastUpdated: 'Mis à jour {{time}}',
  aiRefinedLabel: 'Interprété avec Cuadralo AI',
  deterministicLabel: 'Analyse vérifiée sur données réelles',
  backToAccount: 'Votre compte',
  summaryActive: 'Opportunités actives',
  summaryImpact: 'Impact potentiel estimé',
  summaryCompleted: 'Stratégies terminées',
  summaryNoImpact: 'Montant non estimable',
  tabs: { active: 'Actives', history: 'Historique' },
  filters: { all: 'Toutes', sales: 'Ventes', inventory: 'Inventaire', profitability: 'Rentabilité', expenses: 'Dépenses' },
  categories: { sales: 'Ventes', inventory: 'Inventaire', profitability: 'Rentabilité', expenses: 'Dépenses' },
  priorities: { high: 'Priorité haute', medium: 'Priorité moyenne', low: 'Priorité basse' },
  statuses: { active: 'Active', completed: 'Terminée', dismissed: 'Ignorée' },
  card: {
    findingLabel: 'Constat basé sur les données',
    strategyLabel: 'Stratégie recommandée',
    impactLabel: 'Impact potentiel',
    exploreBtn: 'Explorer la stratégie',
    completeBtn: 'Terminer',
    dismissBtn: 'Ignorer',
    reopenBtn: 'Réactiver',
    completedOn: 'Terminée {{date}}',
    dismissedOn: 'Ignorée {{date}}',
  },
  feedback: {
    refreshed: 'Analyse des opportunités actualisée.',
    completed: 'Stratégie marquée comme terminée.',
    dismissed: 'Recommandation déplacée dans l’historique.',
    reopened: 'Opportunité réactivée.',
    cooldownNotice: 'Analyse récente. Affichage des résultats enregistrés.',
  },
  states: {
    loading: 'Analyse de vos indicateurs réels de ventes, stocks et dépenses...',
    errorTitle: 'Impossible de charger les opportunités de croissance',
    errorDesc: 'Vérifiez votre connexion puis réessayez.',
    retryBtn: 'Réessayer',
    restrictedTitle: 'Réservé aux propriétaires et administrateurs',
    restrictedDesc: 'Les opportunités de croissance analysent marges, chiffre d’affaires et dépenses. Accès réservé aux propriétaires et administrateurs.',
    insufficientTitle: 'Pas encore assez de données pour des stratégies ciblées',
    insufficientDesc: 'Cuadralo Insights n’invente jamais de conseils génériques. Enregistrez des opérations réelles pour détecter de vraies opportunités.',
    insufficientHintSales: 'Enregistrez au moins 3 ventes finalisées pour analyser tendances et panier moyen.',
    insufficientHintProducts: 'Ajoutez des produits avec stock et coût pour mesurer rotation et marge.',
    insufficientHintExpenses: 'Saisissez vos dépenses pour repérer les postes à optimiser.',
    actionRecordSale: 'Enregistrer une vente',
    actionAddProduct: 'Ajouter un produit',
    actionRecordExpense: 'Enregistrer une dépense',
    emptyActiveTitle: 'Votre activité est sous contrôle',
    emptyActiveDesc: 'Aucune opportunité en attente pour le moment. Relancez l’analyse après de nouvelles ventes.',
    emptyFilteredTitle: 'Aucune opportunité dans cette catégorie',
    emptyFilteredDesc: 'Aucune recommandation active ne correspond à ce filtre.',
    clearFilterBtn: 'Voir toutes les catégories',
    emptyHistoryTitle: 'Aucun historique pour le moment',
    emptyHistoryDesc: 'Les stratégies terminées ou ignorées apparaîtront ici.',
    readOnlyNotice: 'Votre abonnement est en lecture seule. Vous pouvez consulter les recommandations existantes, mais l’actualisation nécessite un forfait actif.',
  },
  periods: {
    last30Days: '30 derniers jours',
    last60Days: '60 derniers jours',
    vsPrevious30Days: '30 derniers jours vs. 30 jours précédents',
  },
  engine: {
    salesDropTitle: 'Relancez vos revenus après la baisse récente',
    salesDropFinding: 'Votre chiffre d’affaires a baissé de {{dropPct}} % sur 30 jours ({{current}} contre {{previous}}) pour {{salesCount}} ventes.',
    salesDropStrategy: 'Mettez en avant vos meilleures ventes avec une offre courte et vérifiez les ruptures de stock sur vos jours forts.',
    salesDropImpact: 'Écart de revenus récupérable',
    salesDropPrompt: 'Aide-moi à bâtir un plan d’action pour récupérer une baisse de {{dropPct}} % du chiffre d’affaires sur 30 jours ({{current}} vs {{previous}}, {{salesCount}} ventes) sans exécuter de modifications automatiques.',

    salesMomentumTitle: 'Capitalisez sur vos produits moteurs',
    salesMomentumFinding: 'Vos revenus ont progressé de {{growthPct}} % ({{current}} vs {{previous}}), portés par {{product}} ({{units}} unités).',
    salesMomentumStrategy: 'Sécurisez le stock de {{product}} et associez-le à des articles complémentaires pour augmenter le panier moyen ({{avgTicket}}).',
    salesMomentumImpact: 'Potentiel d’augmentation du panier (+10 %)',
    salesMomentumPrompt: 'Mes revenus ont augmenté de {{growthPct}} % ({{current}} vs {{previous}}) grâce à {{product}} ({{units}} unités, panier moyen {{avgTicket}}). Propose une stratégie commerciale sans modifier les données.',

    lowMarginTitle: 'Améliorez la marge de {{product}}',
    lowMarginFinding: '{{product}} a généré {{revenue}} ({{units}} u.), mais avec une marge brute de seulement {{marginPct}} % (prix {{price}} vs coût {{cost}}).',
    lowMarginStrategy: 'Étudiez un ajustement progressif vers {{targetPrice}} ou renégociez le coût fournisseur pour viser une marge de 28 %.',
    lowMarginImpact: 'Marge additionnelle estimée (30 j)',
    lowMarginPrompt: 'Analysons la rentabilité de « {{product}} » : {{units}} unités pour {{revenue}} avec une marge de {{marginPct}} % (prix {{price}}, coût {{cost}}). Propose des pistes sans modifier les prix.',

    missingCostsTitle: 'Renseignez le coût de vos meilleures ventes',
    missingCostsFinding: '{{count}} produits phares (dont {{product}}) n’ont pas de coût unitaire enregistré.',
    missingCostsStrategy: 'Ajoutez le coût d’achat de ces articles pour mesurer leur rentabilité réelle.',
    missingCostsPrompt: 'J’ai {{count}} produits phares sans coût unitaire (comme {{product}}). Explique comment prioriser la saisie des coûts et quelles marges viser sans rien modifier.',

    lowRotationTitle: 'Libérez la trésorerie immobilisée en stock lent',
    lowRotationFinding: '{{count}} produits (dont {{product}}) totalisent {{units}} unités sans vente depuis 30 jours, immobilisant {{tiedCapital}}.',
    lowRotationStrategy: 'Créez des lots associant {{product}} à des produits rapides ou lancez une opération de déstockage ciblée.',
    lowRotationImpact: 'Trésorerie récupérable estimée',
    lowRotationPrompt: 'J’ai {{count}} produits à faible rotation (dont {{product}}), soit {{units}} unités et {{tiedCapital}} immobilisés sur 30 jours. Propose un plan de déstockage sans exécuter de changements.',

    expenseSpikeTitle: 'Maîtrisez la hausse des dépenses en {{category}}',
    expenseSpikeFinding: 'Les dépenses en {{category}} ont augmenté de {{increasePct}} % sur 30 jours ({{current}} vs {{previous}}).',
    expenseSpikeStrategy: 'Vérifiez les dernières factures de {{category}}, comparez des fournisseurs et fixez un plafond mensuel.',
    expenseSpikeImpact: 'Économie potentielle',
    expenseSpikePrompt: 'Mes dépenses en « {{category}} » ont grimpé de {{increasePct}} % sur 30 jours ({{current}} vs {{previous}}). Aide-moi à établir un plan de réduction sans modifier les enregistrements.',

    expenseRatioTitle: 'Allégez le poids des charges sur vos revenus',
    expenseRatioFinding: 'Vos dépenses ({{expenses}}) représentent {{ratioPct}} % des revenus nets ({{netRevenue}}) sur 30 jours, dominées par {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Priorisez la renégociation du poste {{category}} et réduisez les frais récurrents non essentiels.',
    expenseRatioImpact: 'Économie estimée (-15 %)',
    expenseRatioPrompt: 'Mes dépenses ({{expenses}}) absorbent {{ratioPct}} % de mes revenus nets ({{netRevenue}}) sur 30 jours, surtout en {{category}} ({{categoryAmount}}). Propose un plan d’optimisation sans modifier de données.',

    crossSellPairTitle: 'Créez un lot {{productA}} + {{productB}}',
    crossSellPairFinding: '{{productA}} et {{productB}} ont été achetés ensemble dans {{pairCount}} commandes sur les 60 derniers jours.',
    crossSellPairStrategy: 'Proposez un pack combiné avec 5 % à 8 % d’avantage en caisse pour augmenter le panier moyen.',
    crossSellPairImpact: 'Revenu additionnel estimé (30 j)',
    crossSellPairPrompt: '« {{productA}} » et « {{productB}} » ont été achetés ensemble {{pairCount}} fois en 60 jours. Aide-moi à concevoir une offre groupée rentable sans modifier le catalogue.',

    crossSellAnchorTitle: 'Développez la vente croisée autour de {{product}}',
    crossSellAnchorFinding: '{{product}} figure dans {{ordersCount}} ventes sur 60 jours, mais {{soloPct}} % ne contenaient qu’un seul article.',
    crossSellAnchorStrategy: 'Proposez un article complémentaire abordable en caisse lors de chaque achat de {{product}}.',
    crossSellAnchorImpact: 'Potentiel additionnel (15 % conversion)',
    crossSellAnchorPrompt: '« {{product}} » apparaît dans {{ordersCount}} ventes en 60 jours dont {{soloPct}} % en article unique. Suggère des ventes croisées adaptées sans exécuter de modifications.',

    restockTitle: 'Réapprovisionnez {{product}} avant de manquer des ventes',
    restockOutOfStockFinding: '{{product}} est en rupture de stock alors qu’il s’écoule à {{velocity}} u./jour ({{units}} u. en 30 j).',
    restockLowCoverFinding: '{{product}} n’a plus que {{stock}} u. en stock (~{{daysLeft}} jours de couverture à {{velocity}} u./jour).',
    restockStrategy: 'Planifiez une commande prioritaire d’au moins {{reorderQty}} unités pour couvrir 3 semaines de demande.',
    restockImpact: 'Revenus à risque (14 jours)',
    restockPrompt: '« {{product}} » a {{stock}} unités en stock pour un rythme de {{velocity}} u./jour ({{units}} u. en 30 j). Aide-moi à préparer un réapprovisionnement ({{reorderQty}} u. suggérées) sans ajuster le stock.',

    demandPeakTitle: 'Exploitez votre pic de demande du {{peakDay}}',
    demandPeakFinding: 'Le {{peakDay}} génère en moyenne {{peakAvg}} ({{ratio}}× un jour standard), contre {{slowAvg}} le {{slowDay}}.',
    demandPeakStrategy: 'Renforcez le stock et l’accueil le {{peakDay}} et testez des promotions ciblées le {{slowDay}}.',
    demandPeakImpact: 'Revenu supplémentaire (+25 % le {{slowDay}})',
    demandPeakPrompt: 'Sur 60 jours, mon pic de ventes est le {{peakDay}} (moyenne {{peakAvg}}) et le jour le plus calme est le {{slowDay}} ({{slowAvg}}). Propose un plan opérationnel et promotionnel sans modifier les données.',

    lossVoidTitle: 'Réduisez le taux de ventes annulées',
    lossVoidFinding: '{{voidCount}} ventes ({{voidRatePct}} %) ont été annulées pour {{voidTotal}} sur les 30 derniers jours.',
    lossVoidStrategy: 'Analysez les causes d’annulation avec l’équipe et vérifiez les articles avant l’encaissement.',
    lossVoidImpact: 'Valeur totale annulée',
    lossVoidPrompt: 'J’ai eu {{voidCount}} ventes annulées ({{voidRatePct}} %) pour {{voidTotal}} en 30 jours. Aide-moi à instaurer des contrôles préventifs sans modifier les données.',

    lossShrinkageTitle: 'Vérifiez les sorties manuelles et pertes de stock',
    lossShrinkageFinding: '{{removalCount}} sorties manuelles ont retiré {{units}} unités (valeur {{lossValue}}), principalement sur {{product}}.',
    lossShrinkageStrategy: 'Planifiez des inventaires tournants hebdomadaires sur ces articles avec motif obligatoire.',
    lossShrinkageImpact: 'Valeur de stock retirée',
    lossShrinkagePrompt: 'Il y a eu {{removalCount}} sorties manuelles de {{units}} unités ({{lossValue}}), surtout sur « {{product}} ». Propose un plan de prévention des pertes sans ajuster le stock.',

    lossDiscountTitle: 'Encadrez l’impact des remises sur la marge',
    lossDiscountFinding: 'Les remises ont atteint {{discountTotal}} sur 30 jours, soit {{discountPct}} % des ventes brutes.',
    lossDiscountStrategy: 'Remplacez les remises ponctuelles par des paliers de volume ou des packs encadrés.',
    lossDiscountImpact: 'Remises accordées sur 30 jours',
    lossDiscountPrompt: 'Les remises ont atteint {{discountTotal}} en 30 jours ({{discountPct}} % des ventes brutes). Aide-moi à définir une politique de remises rentable sans modifier les paramètres.',
  },
};

const it: GrowthInsightsDictionary = {
  navLabel: 'Opportunità di crescita',
  title: 'Opportunità di crescita',
  subtitle: 'Strategie concrete basate su vendite, inventario, margini e spese reali.',
  refreshBtn: 'Aggiorna analisi',
  refreshingBtn: 'Analisi in corso...',
  lastUpdated: 'Aggiornato {{time}}',
  aiRefinedLabel: 'Interpretato con Cuadralo AI',
  deterministicLabel: 'Analisi verificata su dati reali',
  backToAccount: 'Il tuo account',
  summaryActive: 'Opportunità attive',
  summaryImpact: 'Impatto potenziale stimato',
  summaryCompleted: 'Strategie completate',
  summaryNoImpact: 'Nessun importo stimabile',
  tabs: { active: 'Attive', history: 'Cronologia' },
  filters: { all: 'Tutte', sales: 'Vendite', inventory: 'Inventario', profitability: 'Redditività', expenses: 'Spese' },
  categories: { sales: 'Vendite', inventory: 'Inventario', profitability: 'Redditività', expenses: 'Spese' },
  priorities: { high: 'Priorità alta', medium: 'Priorità media', low: 'Priorità bassa' },
  statuses: { active: 'Attiva', completed: 'Completata', dismissed: 'Ignorata' },
  card: {
    findingLabel: 'Evidenza basata sui dati',
    strategyLabel: 'Strategia consigliata',
    impactLabel: 'Impatto potenziale',
    exploreBtn: 'Esplora strategia',
    completeBtn: 'Completa',
    dismissBtn: 'Ignora',
    reopenBtn: 'Riattiva',
    completedOn: 'Completata {{date}}',
    dismissedOn: 'Ignorata {{date}}',
  },
  feedback: {
    refreshed: 'Analisi delle opportunità aggiornata.',
    completed: 'Strategia segnata come completata.',
    dismissed: 'Raccomandazione spostata nella cronologia.',
    reopened: 'Opportunità riattivata.',
    cooldownNotice: 'Analisi aggiornata di recente. Visualizzazione dei risultati salvati.',
  },
  states: {
    loading: 'Analisi dei dati reali di vendite, inventario e spese...',
    errorTitle: 'Impossibile caricare le opportunità di crescita',
    errorDesc: 'Controlla la connessione e riprova.',
    retryBtn: 'Riprova',
    restrictedTitle: 'Riservato a proprietari e amministratori',
    restrictedDesc: 'Le opportunità di crescita analizzano margini, ricavi e spese aziendali. Solo proprietari e amministratori possono accedervi.',
    insufficientTitle: 'Dati ancora insufficienti per consigli personalizzati',
    insufficientDesc: 'Cuadralo Insights non inventa mai suggerimenti generici. Registra operazioni reali per rilevare opportunità autentiche.',
    insufficientHintSales: 'Registra almeno 3 vendite completate per analizzare trend e scontrino medio.',
    insufficientHintProducts: 'Aggiungi prodotti con scorte e costo unitario per misurare rotazione e margini.',
    insufficientHintExpenses: 'Registra le spese operative per individuare possibilità di risparmio.',
    actionRecordSale: 'Registra vendita',
    actionAddProduct: 'Aggiungi prodotto',
    actionRecordExpense: 'Registra spesa',
    emptyActiveTitle: 'Tutto sotto controllo',
    emptyActiveDesc: 'Nessuna opportunità in sospeso al momento. Aggiorna l’analisi dopo nuove operazioni.',
    emptyFilteredTitle: 'Nessuna opportunità in questa categoria',
    emptyFilteredDesc: 'Nessuna raccomandazione attiva corrisponde al filtro scelto.',
    clearFilterBtn: 'Mostra tutte le categorie',
    emptyHistoryTitle: 'Nessuna cronologia disponibile',
    emptyHistoryDesc: 'Le strategie completate o ignorate appariranno qui.',
    readOnlyNotice: 'L’abbonamento è in sola lettura. Puoi consultare i consigli salvati, ma aggiornare o cambiare stato richiede un piano attivo.',
  },
  periods: {
    last30Days: 'Ultimi 30 giorni',
    last60Days: 'Ultimi 60 giorni',
    vsPrevious30Days: 'Ultimi 30 giorni vs. 30 giorni precedenti',
  },
  engine: {
    salesDropTitle: 'Recupera il recente calo dei ricavi',
    salesDropFinding: 'I ricavi sono calati del {{dropPct}}% negli ultimi 30 giorni ({{current}} vs {{previous}}) su {{salesCount}} vendite.',
    salesDropStrategy: 'Rilancia la domanda con una promo mirata sui bestseller e verifica eventuali rotture di stock.',
    salesDropImpact: 'Divario di ricavi recuperabile',
    salesDropPrompt: 'Aiutami a creare un piano per recuperare il calo del {{dropPct}}% negli ultimi 30 giorni ({{current}} vs {{previous}}, {{salesCount}} vendite) senza applicare modifiche automatiche.',

    salesMomentumTitle: 'Sfrutta la spinta dei prodotti leader',
    salesMomentumFinding: 'I ricavi sono cresciuti del {{growthPct}}% ({{current}} vs {{previous}}), guidati da {{product}} ({{units}} unità).',
    salesMomentumStrategy: 'Assicura scorte per {{product}} e abbinalo ad articoli complementari per alzare lo scontrino medio ({{avgTicket}}).',
    salesMomentumImpact: 'Potenziale aumento scontrino (+10%)',
    salesMomentumPrompt: 'I ricavi sono cresciuti del {{growthPct}}% ({{current}} vs {{previous}}) guidati da {{product}} ({{units}} unità, scontrino medio {{avgTicket}}). Proponi un piano commerciale senza modificare dati.',

    lowMarginTitle: 'Ottimizza il margine di {{product}}',
    lowMarginFinding: '{{product}} ha generato {{revenue}} ({{units}} u.), ma con un margine lordo di solo {{marginPct}}% (prezzo {{price}} vs costo {{cost}}).',
    lowMarginStrategy: 'Valuta un adeguamento graduale verso {{targetPrice}} o rinegozia il costo fornitore verso un margine del 28%.',
    lowMarginImpact: 'Profitto aggiuntivo stimato (30 gg)',
    lowMarginPrompt: 'Analizziamo la redditività di "{{product}}": {{units}} unità per {{revenue}} con margine {{marginPct}}% (prezzo {{price}}, costo {{cost}}). Suggerisci azioni senza cambiare i prezzi.',

    missingCostsTitle: 'Inserisci il costo dei prodotti più venduti',
    missingCostsFinding: '{{count}} prodotti top (incluso {{product}}) non hanno ancora un costo unitario registrato.',
    missingCostsStrategy: 'Aggiungi il costo d’acquisto per conoscere il margine reale dei tuoi articoli principali.',
    missingCostsPrompt: 'Ho {{count}} prodotti principali senza costo unitario (come {{product}}). Spiegami come prioritizzare l’inserimento costi senza modificare dati.',

    lowRotationTitle: 'Libera liquidità bloccata in scorte lente',
    lowRotationFinding: '{{count}} prodotti (guidati da {{product}}) hanno {{units}} unità invendute da 30 giorni per {{tiedCapital}}.',
    lowRotationStrategy: 'Crea bundle con articoli ad alta rotazione o una promozione a tempo per recuperare liquidità.',
    lowRotationImpact: 'Liquidità recuperabile stimata',
    lowRotationPrompt: 'Ho {{count}} prodotti fermi (come {{product}}) per {{units}} unità e {{tiedCapital}} bloccati in 30 giorni. Proponi un piano di smaltimento senza modifiche automatiche.',

    expenseSpikeTitle: 'Contieni l’aumento delle spese in {{category}}',
    expenseSpikeFinding: 'Le spese in {{category}} sono aumentate del {{increasePct}}% in 30 giorni ({{current}} vs {{previous}}).',
    expenseSpikeStrategy: 'Verifica le fatture recenti di {{category}}, confronta fornitori e imposta un tetto mensile.',
    expenseSpikeImpact: 'Risparmio potenziale',
    expenseSpikePrompt: 'Le spese in "{{category}}" sono salite del {{increasePct}}% in 30 giorni ({{current}} vs {{previous}}). Aiutami a ridurle senza modificare registri.',

    expenseRatioTitle: 'Riduci il peso delle spese sui ricavi',
    expenseRatioFinding: 'Le spese ({{expenses}}) hanno assorbito il {{ratioPct}}% dei ricavi netti ({{netRevenue}}) in 30 giorni, guidate da {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Rinegozia i costi di {{category}} e rivedi le spese ricorrenti non essenziali.',
    expenseRatioImpact: 'Risparmio stimato ottimizzando il 15%',
    expenseRatioPrompt: 'Le spese ({{expenses}}) pesano per il {{ratioPct}}% sui ricavi netti ({{netRevenue}}) in 30 giorni, guidate da {{category}} ({{categoryAmount}}). Proponi un piano senza modificare dati.',

    crossSellPairTitle: 'Crea un bundle con {{productA}} e {{productB}}',
    crossSellPairFinding: '{{productA}} e {{productB}} sono stati acquistati insieme in {{pairCount}} ordini negli ultimi 60 giorni.',
    crossSellPairStrategy: 'Proponi un pacchetto combinato con un piccolo vantaggio (5%–8%) in cassa per aumentare il carrello.',
    crossSellPairImpact: 'Ricavi extra stimati (30 gg)',
    crossSellPairPrompt: '"{{productA}}" e "{{productB}}" sono stati acquistati insieme {{pairCount}} volte in 60 giorni. Aiutami a creare un bundle redditizio senza modificare il catalogo.',

    crossSellAnchorTitle: 'Attiva il cross-selling da {{product}}',
    crossSellAnchorFinding: '{{product}} è stato venduto in {{ordersCount}} ordini in 60 giorni, ma il {{soloPct}}% erano ordini singoli.',
    crossSellAnchorStrategy: 'Abbina un prodotto complementare accessibile da proporre in cassa insieme a {{product}}.',
    crossSellAnchorImpact: 'Ricavo aggiuntivo potenziale (15%)',
    crossSellAnchorPrompt: '"{{product}}" appare in {{ordersCount}} vendite in 60 giorni e il {{soloPct}}% erano ordini singoli. Suggerisci abbinamenti dal catalogo senza fare modifiche.',

    restockTitle: 'Riordina {{product}} prima di perdere vendite',
    restockOutOfStockFinding: '{{product}} è esaurito nonostante una domanda di {{velocity}} u./giorno ({{units}} u. in 30 giorni).',
    restockLowCoverFinding: '{{product}} ha solo {{stock}} u. in magazzino (~{{daysLeft}} giorni di copertura a {{velocity}} u./giorno).',
    restockStrategy: 'Pianifica un riordino prioritario di almeno {{reorderQty}} unità per coprire 3 settimane di vendite.',
    restockImpact: 'Ricavi a rischio (14 giorni)',
    restockPrompt: '"{{product}}" ha {{stock}} unità con velocità di {{velocity}} u./giorno ({{units}} u. in 30 gg). Prepara un piano di riordino ({{reorderQty}} u. suggerite) senza modificare le scorte.',

    demandPeakTitle: 'Valorizza il picco di domanda del {{peakDay}}',
    demandPeakFinding: 'Il {{peakDay}} registra in media {{peakAvg}} ({{ratio}}× la media), mentre il {{slowDay}} registra {{slowAvg}}.',
    demandPeakStrategy: 'Prepara scorte e personale per il {{peakDay}} e testa promozioni dedicate il {{slowDay}}.',
    demandPeakImpact: 'Ricavo extra (+25% il {{slowDay}})',
    demandPeakPrompt: 'In 60 giorni il picco è {{peakDay}} (media {{peakAvg}}) e il giorno più debole è {{slowDay}} ({{slowAvg}}). Proponi un piano operativo e promozionale senza applicare modifiche.',

    lossVoidTitle: 'Riduci il tasso di vendite annullate',
    lossVoidFinding: 'Sono state annullate {{voidCount}} vendite ({{voidRatePct}}%) per {{voidTotal}} negli ultimi 30 giorni.',
    lossVoidStrategy: 'Analizza le cause ricorrenti con il team e verifica il carrello prima della conferma.',
    lossVoidImpact: 'Valore totale annullato',
    lossVoidPrompt: 'Ho avuto {{voidCount}} vendite annullate ({{voidRatePct}}%) per {{voidTotal}} in 30 giorni. Suggerisci controlli preventivi senza alterare i dati.',

    lossShrinkageTitle: 'Controlla le uscite manuali e gli ammanchi',
    lossShrinkageFinding: '{{removalCount}} uscite manuali hanno rimosso {{units}} unità (valore {{lossValue}}), soprattutto per {{product}}.',
    lossShrinkageStrategy: 'Introduci conteggi ciclici settimanali sugli articoli più rettificati con motivazione documentata.',
    lossShrinkageImpact: 'Valore di inventario rimosso',
    lossShrinkagePrompt: 'Ci sono state {{removalCount}} uscite manuali per {{units}} unità ({{lossValue}}), soprattutto "{{product}}". Proponi un piano di prevenzione perdite senza cambiare lo stock.',

    lossDiscountTitle: 'Proteggi i margini dagli sconti eccessivi',
    lossDiscountFinding: 'Gli sconti hanno raggiunto {{discountTotal}} in 30 giorni, pari al {{discountPct}}% delle vendite lorde.',
    lossDiscountStrategy: 'Usa regole chiare su quantità o bundle anziché sconti discrezionali per tutelare l’utile.',
    lossDiscountImpact: 'Sconti concessi in 30 giorni',
    lossDiscountPrompt: 'Gli sconti hanno raggiunto {{discountTotal}} in 30 giorni ({{discountPct}}% delle vendite lorde). Aiutami a definire una politica sconti più sostenibile senza modificare le impostazioni.',
  },
};

const de: GrowthInsightsDictionary = {
  navLabel: 'Wachstumschancen',
  title: 'Wachstumschancen',
  subtitle: 'Konkrete Strategien auf Basis Ihrer realen Verkäufe, Bestände, Margen und Ausgaben.',
  refreshBtn: 'Analyse aktualisieren',
  refreshingBtn: 'Analysiere...',
  lastUpdated: 'Aktualisiert {{time}}',
  aiRefinedLabel: 'Interpretiert mit Cuadralo AI',
  deterministicLabel: 'Geprüfte Analyse auf Echtdaten',
  backToAccount: 'Ihr Konto',
  summaryActive: 'Aktive Chancen',
  summaryImpact: 'Geschätztes Potenzial',
  summaryCompleted: 'Umgesetzte Strategien',
  summaryNoImpact: 'Kein schätzbarer Betrag',
  tabs: { active: 'Aktiv', history: 'Verlauf' },
  filters: { all: 'Alle', sales: 'Umsatz', inventory: 'Inventar', profitability: 'Rentabilität', expenses: 'Ausgaben' },
  categories: { sales: 'Umsatz', inventory: 'Inventar', profitability: 'Rentabilität', expenses: 'Ausgaben' },
  priorities: { high: 'Hohe Priorität', medium: 'Mittlere Priorität', low: 'Niedrige Priorität' },
  statuses: { active: 'Aktiv', completed: 'Erledigt', dismissed: 'Verworfen' },
  card: {
    findingLabel: 'Datenbasierte Erkenntnis',
    strategyLabel: 'Empfohlene Strategie',
    impactLabel: 'Potenzielle Wirkung',
    exploreBtn: 'Strategie erkunden',
    completeBtn: 'Abschließen',
    dismissBtn: 'Verwerfen',
    reopenBtn: 'Reaktivieren',
    completedOn: 'Erledigt {{date}}',
    dismissedOn: 'Verworfen {{date}}',
  },
  feedback: {
    refreshed: 'Wachstumsanalyse aktualisiert.',
    completed: 'Strategie als erledigt markiert.',
    dismissed: 'Empfehlung in den Verlauf verschoben.',
    reopened: 'Chance reaktiviert.',
    cooldownNotice: 'Analyse kürzlich aktualisiert. Gespeicherte Ergebnisse werden angezeigt.',
  },
  states: {
    loading: 'Ihre realen Umsatz-, Bestands- und Ausgabendaten werden analysiert...',
    errorTitle: 'Wachstumschancen konnten nicht geladen werden',
    errorDesc: 'Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.',
    retryBtn: 'Erneut versuchen',
    restrictedTitle: 'Nur für Inhaber und Administratoren',
    restrictedDesc: 'Wachstumschancen analysieren Margen, Gesamtumsatz und Ausgaben. Nur Inhaber und Administratoren haben Zugriff.',
    insufficientTitle: 'Noch nicht genügend Daten für Empfehlungen',
    insufficientDesc: 'Cuadralo Insights erfindet keine generischen Tipps. Erfassen Sie reale Vorgänge, um echte Muster zu erkennen.',
    insufficientHintSales: 'Erfassen Sie mindestens 3 abgeschlossene Verkäufe für Trend- und Bonanalysen.',
    insufficientHintProducts: 'Fügen Sie Produkte mit Bestand und Einkaufspreis hinzu.',
    insufficientHintExpenses: 'Erfassen Sie Betriebsausgaben, um Sparpotenziale zu erkennen.',
    actionRecordSale: 'Verkauf erfassen',
    actionAddProduct: 'Produkt hinzufügen',
    actionRecordExpense: 'Ausgabe erfassen',
    emptyActiveTitle: 'Alles im grünen Bereich',
    emptyActiveDesc: 'Derzeit liegen keine offenen Wachstumshinweise vor. Aktualisieren Sie nach neuen Buchungen.',
    emptyFilteredTitle: 'Keine Chancen in dieser Kategorie',
    emptyFilteredDesc: 'Für den gewählten Filter gibt es keine aktiven Empfehlungen.',
    clearFilterBtn: 'Alle Kategorien anzeigen',
    emptyHistoryTitle: 'Noch kein Verlauf',
    emptyHistoryDesc: 'Abgeschlossene oder verworfene Strategien erscheinen hier.',
    readOnlyNotice: 'Ihr Abonnement ist schreibgeschützt. Gespeicherte Empfehlungen bleiben sichtbar; Aktualisierungen erfordern einen aktiven Plan.',
  },
  periods: {
    last30Days: 'Letzte 30 Tage',
    last60Days: 'Letzte 60 Tage',
    vsPrevious30Days: 'Letzte 30 Tage vs. vorherige 30 Tage',
  },
  engine: {
    salesDropTitle: 'Jüngsten Umsatzrückgang aufholen',
    salesDropFinding: 'Der Umsatz sank in den letzten 30 Tagen um {{dropPct}} % ({{current}} vs. {{previous}}) bei {{salesCount}} Verkäufen.',
    salesDropStrategy: 'Starten Sie eine gezielte Aktion für Bestseller und prüfen Sie Engpässe an starken Tagen.',
    salesDropImpact: 'Aufholbare Umsatzlücke',
    salesDropPrompt: 'Hilf mir mit einem Aktionsplan gegen den Umsatzrückgang von {{dropPct}} % in 30 Tagen ({{current}} vs. {{previous}}, {{salesCount}} Verkäufe), ohne Änderungen automatisch auszuführen.',

    salesMomentumTitle: 'Schwung der Top-Seller nutzen',
    salesMomentumFinding: 'Der Umsatz stieg um {{growthPct}} % ({{current}} vs. {{previous}}), angeführt von {{product}} ({{units}} Stk.).',
    salesMomentumStrategy: 'Sichern Sie den Bestand von {{product}} und kombinieren Sie es mit Zusatzartikeln zur Steigerung des Durchschnittsbons ({{avgTicket}}).',
    salesMomentumImpact: 'Zusatzpotenzial (+10 % Bon)',
    salesMomentumPrompt: 'Mein Umsatz wuchs um {{growthPct}} % ({{current}} vs. {{previous}}) mit {{product}} als Spitzenreiter ({{units}} Stk., Ø Bon {{avgTicket}}). Erstelle einen Wachstumsplan ohne automatische Änderungen.',

    lowMarginTitle: 'Marge bei {{product}} verbessern',
    lowMarginFinding: '{{product}} erzielte {{revenue}} ({{units}} Stk.), aber nur {{marginPct}} % Bruttomarge (Preis {{price}} vs. Kosten {{cost}}).',
    lowMarginStrategy: 'Prüfen Sie eine schrittweise Preisanpassung Richtung {{targetPrice}} oder verhandeln Sie den Einkaufspreis Richtung 28 % Marge.',
    lowMarginImpact: 'Geschätzter Zusatzgewinn (30 Tage)',
    lowMarginPrompt: 'Analysiere die Rentabilität von „{{product}}“: {{units}} Stk. für {{revenue}} bei {{marginPct}} % Marge (Preis {{price}}, Kosten {{cost}}). Entwickle Optionen ohne Preise zu ändern.',

    missingCostsTitle: 'Einkaufspreise für Top-Produkte erfassen',
    missingCostsFinding: 'Bei {{count}} umsatzstarken Produkten (u. a. {{product}}) fehlt der Stückkostenpreis.',
    missingCostsStrategy: 'Ergänzen Sie die Einkaufskosten, um echte Margen statt nur Umsatz zu messen.',
    missingCostsPrompt: 'Bei {{count}} Top-Produkten (wie {{product}}) fehlen Stückkosten. Zeige mir, wie ich das priorisiere, ohne Änderungen auszuführen.',

    lowRotationTitle: 'Gebundenes Kapital in Langsamdrehern lösen',
    lowRotationFinding: '{{count}} Produkte (u. a. {{product}}) haben {{units}} unverkaufte Einheiten seit 30 Tagen im Wert von {{tiedCapital}}.',
    lowRotationStrategy: 'Bündeln Sie {{product}} mit Schnelldrehern oder nutzen Sie einen zeitlich begrenzten Abverkauf.',
    lowRotationImpact: 'Schätzbare freisetzbare Liquidität',
    lowRotationPrompt: 'Ich habe {{count}} Langsamdreher (wie {{product}}) mit {{units}} Einheiten und {{tiedCapital}} Bestandswert seit 30 Tagen. Entwickle einen Abverkaufsplan ohne automatische Änderungen.',

    expenseSpikeTitle: 'Ausgabenanstieg bei {{category}} begrenzen',
    expenseSpikeFinding: 'Ausgaben für {{category}} stiegen in 30 Tagen um {{increasePct}} % ({{current}} vs. {{previous}}).',
    expenseSpikeStrategy: 'Prüfen Sie aktuelle Belege für {{category}}, vergleichen Sie Anbieter und setzen Sie ein Monatslimit.',
    expenseSpikeImpact: 'Mögliche Ersparnis',
    expenseSpikePrompt: 'Meine Ausgaben für „{{category}}“ stiegen in 30 Tagen um {{increasePct}} % ({{current}} vs. {{previous}}). Hilf mir mit einem Sparplan ohne Datensätze zu ändern.',

    expenseRatioTitle: 'Kostenquote im Verhältnis zum Umsatz senken',
    expenseRatioFinding: 'Ausgaben ({{expenses}}) machten {{ratioPct}} % des Nettoumsatzes ({{netRevenue}}) aus, angeführt von {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Priorisieren Sie Einsparungen bei {{category}} und prüfen Sie laufende Fixkosten.',
    expenseRatioImpact: 'Geschätzte Ersparnis (15 %)',
    expenseRatioPrompt: 'Ausgaben ({{expenses}}) betrugen {{ratioPct}} % des Nettoumsatzes ({{netRevenue}}) in 30 Tagen, vor allem {{category}} ({{categoryAmount}}). Erstelle einen Optimierungsplan ohne Änderungen.',

    crossSellPairTitle: 'Bundle aus {{productA}} und {{productB}} anbieten',
    crossSellPairFinding: '{{productA}} und {{productB}} wurden in 60 Tagen {{pairCount}}-mal gemeinsam gekauft.',
    crossSellPairStrategy: 'Bieten Sie ein Kombipaket mit 5 %–8 % Vorteil an der Kasse an.',
    crossSellPairImpact: 'Geschätzter Zusatzumsatz (30 Tage)',
    crossSellPairPrompt: '„{{productA}}“ und „{{productB}}“ wurden {{pairCount}}-mal zusammen gekauft. Hilf mir ein profitables Bundle zu entwerfen ohne den Katalog zu ändern.',

    crossSellAnchorTitle: 'Cross-Selling über {{product}} ausbauen',
    crossSellAnchorFinding: '{{product}} war in {{ordersCount}} Verkäufen (60 Tage), davon {{soloPct}} % Einzelartikel-Bons.',
    crossSellAnchorStrategy: 'Definieren Sie einen passenden Ergänzungsartikel als Empfehlung an der Kasse.',
    crossSellAnchorImpact: 'Potenzielle Umsatzsteigerung (15 %)',
    crossSellAnchorPrompt: '„{{product}}“ war in {{ordersCount}} Verkäufen (60 Tage), {{soloPct}} % waren Einzelkäufe. Schlage passende Zusatzartikel vor ohne Änderungen vorzunehmen.',

    restockTitle: '{{product}} rechtzeitig nachbestellen',
    restockOutOfStockFinding: '{{product}} ist ausverkauft bei einer Nachfrage von {{velocity}} Stk./Tag ({{units}} Stk. in 30 Tagen).',
    restockLowCoverFinding: '{{product}} hat nur noch {{stock}} Stk. Bestand (~{{daysLeft}} Tage Reichweite bei {{velocity}} Stk./Tag).',
    restockStrategy: 'Planen Sie eine Nachbestellung von mindestens {{reorderQty}} Einheiten für 3 Wochen Bedarf.',
    restockImpact: 'Gefährdeter Umsatz (14 Tage)',
    restockPrompt: '„{{product}}“ hat {{stock}} Einheiten bei {{velocity}} Stk./Tag ({{units}} Stk. in 30 Tagen). Erstelle einen Nachbestellplan ({{reorderQty}} Stk.) ohne den Bestand zu ändern.',

    demandPeakTitle: 'Nachfragespitze am {{peakDay}} nutzen',
    demandPeakFinding: '{{peakDay}} erzielt im Schnitt {{peakAvg}} ({{ratio}}× eines Normaltags), {{slowDay}} dagegen {{slowAvg}}.',
    demandPeakStrategy: 'Bereiten Sie Bestand und Team für {{peakDay}} vor und testen Sie Aktionen für {{slowDay}}.',
    demandPeakImpact: 'Zusatzumsatz (+25 % am {{slowDay}})',
    demandPeakPrompt: 'In 60 Tagen ist mein stärkster Tag {{peakDay}} (Ø {{peakAvg}}) und mein schwächster {{slowDay}} (Ø {{slowAvg}}). Entwickle einen Plan ohne Änderungen auszuführen.',

    lossVoidTitle: 'Stornoquote bei Verkäufen senken',
    lossVoidFinding: '{{voidCount}} Verkäufe ({{voidRatePct}} %) im Wert von {{voidTotal}} wurden in 30 Tagen storniert.',
    lossVoidStrategy: 'Analysieren Sie Stornogründe im Team und prüfen Sie Warenkörbe vor dem Abschluss.',
    lossVoidImpact: 'Wert stornierter Verkäufe',
    lossVoidPrompt: 'In 30 Tagen wurden {{voidCount}} Verkäufe ({{voidRatePct}} %) über {{voidTotal}} storniert. Hilf mir Kontrollen zu definieren ohne Daten zu ändern.',

    lossShrinkageTitle: 'Manuelle Lagerabgänge und Schwund prüfen',
    lossShrinkageFinding: '{{removalCount}} manuelle Abgänge betrafen {{units}} Einheiten (Wert {{lossValue}}), vor allem {{product}}.',
    lossShrinkageStrategy: 'Führen Sie wöchentliche Stichprobenzählungen ein und dokumentieren Sie jeden Schwundgrund.',
    lossShrinkageImpact: 'Wert entnommener Bestände',
    lossShrinkagePrompt: 'Es gab {{removalCount}} manuelle Lagerabgänge über {{units}} Einheiten ({{lossValue}}), besonders „{{product}}“. Erstelle einen Plan zur Verlustprävention ohne Bestände zu ändern.',

    lossDiscountTitle: 'Rabattwirkung auf die Marge begrenzen',
    lossDiscountFinding: 'Rabatte summierten sich in 30 Tagen auf {{discountTotal}} ({{discountPct}} % des Bruttoumsatzes).',
    lossDiscountStrategy: 'Ersetzen Sie Einzelrabatte durch klare Staffel- oder Bundle-Regeln.',
    lossDiscountImpact: 'Gewährte Rabatte (30 Tage)',
    lossDiscountPrompt: 'Rabatte lagen bei {{discountTotal}} in 30 Tagen ({{discountPct}} % des Bruttoumsatzes). Hilf mir eine margenstarke Rabattregel zu entwerfen ohne Einstellungen zu ändern.',
  },
};

const nl: GrowthInsightsDictionary = {
  navLabel: 'Groeikansen',
  title: 'Groeikansen',
  subtitle: 'Concrete strategieën op basis van je echte verkopen, voorraad, marges en uitgaven.',
  refreshBtn: 'Analyse vernieuwen',
  refreshingBtn: 'Analyseren...',
  lastUpdated: 'Bijgewerkt {{time}}',
  aiRefinedLabel: 'Geïnterpreteerd met Cuadralo AI',
  deterministicLabel: 'Geverifieerde analyse op echte data',
  backToAccount: 'Je account',
  summaryActive: 'Actieve kansen',
  summaryImpact: 'Geschatte potentiële impact',
  summaryCompleted: 'Voltooide strategieën',
  summaryNoImpact: 'Geen schatbaar bedrag',
  tabs: { active: 'Actief', history: 'Geschiedenis' },
  filters: { all: 'Alle', sales: 'Verkoop', inventory: 'Voorraad', profitability: 'Winstgevendheid', expenses: 'Uitgaven' },
  categories: { sales: 'Verkoop', inventory: 'Voorraad', profitability: 'Winstgevendheid', expenses: 'Uitgaven' },
  priorities: { high: 'Hoge prioriteit', medium: 'Gemiddelde prioriteit', low: 'Lage prioriteit' },
  statuses: { active: 'Actief', completed: 'Voltooid', dismissed: 'Genegeerd' },
  card: {
    findingLabel: 'Datagedreven bevinding',
    strategyLabel: 'Aanbevolen strategie',
    impactLabel: 'Potentiële impact',
    exploreBtn: 'Strategie verkennen',
    completeBtn: 'Voltooien',
    dismissBtn: 'Negeren',
    reopenBtn: 'Heropenen',
    completedOn: 'Voltooid {{date}}',
    dismissedOn: 'Genegeerd {{date}}',
  },
  feedback: {
    refreshed: 'Groeianalyse bijgewerkt.',
    completed: 'Strategie gemarkeerd als voltooid.',
    dismissed: 'Aanbeveling verplaatst naar geschiedenis.',
    reopened: 'Kans opnieuw geactiveerd.',
    cooldownNotice: 'Analyse is recent bijgewerkt. Opgeslagen resultaten worden getoond.',
  },
  states: {
    loading: 'Je echte verkoop-, voorraad- en uitgavencijfers worden geanalyseerd...',
    errorTitle: 'Kan groeikansen niet laden',
    errorDesc: 'Controleer je verbinding en probeer het opnieuw.',
    retryBtn: 'Opnieuw proberen',
    restrictedTitle: 'Alleen voor eigenaren en beheerders',
    restrictedDesc: 'Groeikansen analyseren marges, totale omzet en uitgaven. Alleen eigenaren en beheerders hebben toegang.',
    insufficientTitle: 'Nog niet genoeg gegevens voor aanbevelingen',
    insufficientDesc: 'Cuadralo Insights verzint nooit generieke tips. Registreer echte transacties om echte groeikansen te ontdekken.',
    insufficientHintSales: 'Registreer minstens 3 voltooide verkopen voor trends en gemiddelde bon.',
    insufficientHintProducts: 'Voeg producten met voorraad en inkoopprijs toe voor omloop en marge.',
    insufficientHintExpenses: 'Registreer uitgaven om besparingskansen te vinden.',
    actionRecordSale: 'Verkoop registreren',
    actionAddProduct: 'Product toevoegen',
    actionRecordExpense: 'Uitgave registreren',
    emptyActiveTitle: 'Je bedrijf ligt op koers',
    emptyActiveDesc: 'Er zijn momenteel geen openstaande meldingen. Vernieuw na nieuwe verkopen of voorraadmutaties.',
    emptyFilteredTitle: 'Geen kansen in deze categorie',
    emptyFilteredDesc: 'Geen actieve aanbevelingen voor dit filter.',
    clearFilterBtn: 'Alle categorieën tonen',
    emptyHistoryTitle: 'Nog geen geschiedenis',
    emptyHistoryDesc: 'Voltooide of genegeerde strategieën verschijnen hier.',
    readOnlyNotice: 'Je abonnement staat op alleen-lezen. Opgeslagen inzichten blijven zichtbaar; vernieuwen vereist een actief plan.',
  },
  periods: {
    last30Days: 'Laatste 30 dagen',
    last60Days: 'Laatste 60 dagen',
    vsPrevious30Days: 'Laatste 30 dagen vs. vorige 30 dagen',
  },
  engine: {
    salesDropTitle: 'Herstel de recente omzetdaling',
    salesDropFinding: 'Je omzet daalde {{dropPct}}% in de laatste 30 dagen ({{current}} vs. {{previous}}) over {{salesCount}} verkopen.',
    salesDropStrategy: 'Zet een korte actie op je bestsellers in en controleer voorraadtekorten op drukke dagen.',
    salesDropImpact: 'Herstelbare omzetkloof',
    salesDropPrompt: 'Help mij een actieplan te maken om de omzetdaling van {{dropPct}}% in 30 dagen ({{current}} vs. {{previous}}, {{salesCount}} verkopen) te herstellen zonder automatische wijzigingen.',

    salesMomentumTitle: 'Benut de groei van je topproducten',
    salesMomentumFinding: 'De omzet groeide {{growthPct}}% ({{current}} vs. {{previous}}), aangevoerd door {{product}} ({{units}} stuks).',
    salesMomentumStrategy: 'Houd {{product}} op voorraad en combineer met bijverkoop om de gemiddelde bon ({{avgTicket}}) te verhogen.',
    salesMomentumImpact: 'Extra bonpotentieel (+10%)',
    salesMomentumPrompt: 'Mijn omzet steeg {{growthPct}}% ({{current}} vs. {{previous}}) met {{product}} als koploper ({{units}} st., gem. bon {{avgTicket}}). Maak een groeiplan zonder wijzigingen uit te voeren.',

    lowMarginTitle: 'Verbeter de marge van {{product}}',
    lowMarginFinding: '{{product}} leverde {{revenue}} op ({{units}} st.), maar de brutomarge is slechts {{marginPct}}% (prijs {{price}} vs. kostprijs {{cost}}).',
    lowMarginStrategy: 'Overweeg een geleidelijke aanpassing richting {{targetPrice}} of heronderhandel de inkoopprijs richting 28% marge.',
    lowMarginImpact: 'Geschatte extra winst (30 dagen)',
    lowMarginPrompt: 'Analyseer de marge van "{{product}}": {{units}} st. voor {{revenue}} met {{marginPct}}% marge (prijs {{price}}, kost {{cost}}). Geef opties zonder prijzen te wijzigen.',

    missingCostsTitle: 'Vul inkoopprijzen in voor bestsellers',
    missingCostsFinding: '{{count}} topproducten (waaronder {{product}}) hebben nog geen geregistreerde kostprijs.',
    missingCostsStrategy: 'Voeg de inkoopkosten toe om de werkelijke winstgevendheid te zien.',
    missingCostsPrompt: 'Ik heb {{count}} topproducten zonder kostprijs (zoals {{product}}). Help me dit te prioriteren zonder wijzigingen door te voeren.',

    lowRotationTitle: 'Maak kapitaal vrij uit trage voorraad',
    lowRotationFinding: '{{count}} producten (o.a. {{product}}) hebben {{units}} onverkochte stuks in 30 dagen ter waarde van {{tiedCapital}}.',
    lowRotationStrategy: 'Bundel {{product}} met hardlopers of start een tijdelijke opruimactie.',
    lowRotationImpact: 'Geschat vrij te maken kapitaal',
    lowRotationPrompt: 'Ik heb {{count}} traaglopende producten (zoals {{product}}) met {{units}} stuks en {{tiedCapital}} vast in 30 dagen. Maak een verkoopplan zonder automatische wijzigingen.',

    expenseSpikeTitle: 'Beheers stijgende uitgaven in {{category}}',
    expenseSpikeFinding: 'Uitgaven in {{category}} stegen {{increasePct}}% in 30 dagen ({{current}} vs. {{previous}}).',
    expenseSpikeStrategy: 'Controleer recente facturen in {{category}}, vergelijk leveranciers en stel een maandlimiet in.',
    expenseSpikeImpact: 'Mogelijke besparing',
    expenseSpikePrompt: 'Uitgaven in "{{category}}" stegen {{increasePct}}% in 30 dagen ({{current}} vs. {{previous}}). Maak een besparingsplan zonder gegevens te wijzigen.',

    expenseRatioTitle: 'Verlaag de kostendruk op je omzet',
    expenseRatioFinding: 'Uitgaven ({{expenses}}) namen {{ratioPct}}% van de netto-omzet ({{netRevenue}}) in beslag, vooral {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Heronderhandel {{category}} en bekijk terugkerende kosten om het resultaat te verbeteren.',
    expenseRatioImpact: 'Geschatte besparing (15%)',
    expenseRatioPrompt: 'Uitgaven ({{expenses}}) waren {{ratioPct}}% van de netto-omzet ({{netRevenue}}) in 30 dagen, met name {{category}} ({{categoryAmount}}). Stel een besparingsplan op zonder aanpassingen.',

    crossSellPairTitle: 'Maak een bundel met {{productA}} en {{productB}}',
    crossSellPairFinding: '{{productA}} en {{productB}} werden {{pairCount}} keer samen verkocht in de laatste 60 dagen.',
    crossSellPairStrategy: 'Bied een combinatiepakket aan met 5%–8% voordeel bij de kassa.',
    crossSellPairImpact: 'Geschatte extra omzet (30 dagen)',
    crossSellPairPrompt: '"{{productA}}" en "{{productB}}" werden {{pairCount}} keer samen gekocht in 60 dagen. Ontwerp een winstgevende bundel zonder de catalogus te wijzigen.',

    crossSellAnchorTitle: 'Stimuleer bijverkoop rond {{product}}',
    crossSellAnchorFinding: '{{product}} zat in {{ordersCount}} verkopen in 60 dagen, waarvan {{soloPct}}% losse aankopen waren.',
    crossSellAnchorStrategy: 'Koppel een passend aanvullend artikel om aan de kassa aan te bieden bij {{product}}.',
    crossSellAnchorImpact: 'Potentiële extra omzet (15%)',
    crossSellAnchorPrompt: '"{{product}}" zat in {{ordersCount}} verkopen in 60 dagen en {{soloPct}}% waren losse aankopen. Stel bijverkoop-artikelen voor zonder wijzigingen uit te voeren.',

    restockTitle: 'Vul {{product}} aan vóór omzetverlies',
    restockOutOfStockFinding: '{{product}} is uitverkocht bij een vraag van {{velocity}} st./dag ({{units}} st. in 30 dagen).',
    restockLowCoverFinding: '{{product}} heeft nog maar {{stock}} st. op voorraad (~{{daysLeft}} dagen dekking bij {{velocity}} st./dag).',
    restockStrategy: 'Plan een prioritaire bijbestelling van minstens {{reorderQty}} stuks voor 3 weken vraag.',
    restockImpact: 'Risico-omzet (14 dagen)',
    restockPrompt: '"{{product}}" heeft {{stock}} stuks over bij {{velocity}} st./dag ({{units}} st. in 30 dagen). Maak een inkoopplan ({{reorderQty}} st.) zonder voorraad aan te passen.',

    demandPeakTitle: 'Benut je verkooppiek op {{peakDay}}',
    demandPeakFinding: '{{peakDay}} haalt gemiddeld {{peakAvg}} ({{ratio}}× een gewone dag), terwijl {{slowDay}} op {{slowAvg}} ligt.',
    demandPeakStrategy: 'Zorg voor extra voorraad en bezetting op {{peakDay}} en test acties op {{slowDay}}.',
    demandPeakImpact: 'Extra omzet (+25% op {{slowDay}})',
    demandPeakPrompt: 'In 60 dagen is {{peakDay}} mijn piekdag (gem. {{peakAvg}}) en {{slowDay}} het rustigst ({{slowAvg}}). Maak een plan voor beide dagen zonder wijzigingen uit te voeren.',

    lossVoidTitle: 'Verlaag het aantal geannuleerde verkopen',
    lossVoidFinding: '{{voidCount}} verkopen ({{voidRatePct}}%) ter waarde van {{voidTotal}} zijn in 30 dagen geannuleerd.',
    lossVoidStrategy: 'Bespreek oorzaken met het team en controleer winkelwagens vóór afrekenen.',
    lossVoidImpact: 'Totale geannuleerde waarde',
    lossVoidPrompt: 'In 30 dagen zijn {{voidCount}} verkopen ({{voidRatePct}}%) voor {{voidTotal}} geannuleerd. Help controles op te zetten zonder gegevens aan te passen.',

    lossShrinkageTitle: 'Onderzoek handmatige afboekingen en derving',
    lossShrinkageFinding: '{{removalCount}} handmatige afboekingen verwijderden {{units}} stuks (waarde {{lossValue}}), vooral {{product}}.',
    lossShrinkageStrategy: 'Voer wekelijkse tellingen uit voor deze artikelen en leg elke reden vast.',
    lossShrinkageImpact: 'Waarde verwijderde voorraad',
    lossShrinkagePrompt: 'Er waren {{removalCount}} handmatige afboekingen van {{units}} stuks ({{lossValue}}), vooral "{{product}}". Maak een dervingsplan zonder voorraad te wijzigen.',

    lossDiscountTitle: 'Beperk margeverlies door kortingen',
    lossDiscountFinding: 'Kortingen bedroegen {{discountTotal}} in 30 dagen ({{discountPct}}% van de bruto-omzet).',
    lossDiscountStrategy: 'Gebruik vaste volume- of bundelregels in plaats van losse kortingen.',
    lossDiscountImpact: 'Gegeven kortingen (30 dagen)',
    lossDiscountPrompt: 'Kortingen bedroegen {{discountTotal}} in 30 dagen ({{discountPct}}% van bruto-omzet). Help een rendabel kortingsbeleid te maken zonder instellingen te wijzigen.',
  },
};

const ht: GrowthInsightsDictionary = {
  navLabel: 'Opòtinite kwasans',
  title: 'Opòtinite kwasans',
  subtitle: 'Estrateji pratik ki baze sou lavant, envantè, maj ak depans reyèl biznis ou.',
  refreshBtn: 'Mete analiz ajou',
  refreshingBtn: 'Ap analize...',
  lastUpdated: 'Mizajou {{time}}',
  aiRefinedLabel: 'Entèprete ak Cuadralo AI',
  deterministicLabel: 'Analiz verifye sou done reyèl',
  backToAccount: 'Kont ou',
  summaryActive: 'Opòtinite aktif',
  summaryImpact: 'Enpak potansyèl estime',
  summaryCompleted: 'Estrateji ki fini',
  summaryNoImpact: 'Pa gen montan estimab',
  tabs: { active: 'Aktif', history: 'Istwa' },
  filters: { all: 'Tout', sales: 'Lavant', inventory: 'Envantè', profitability: 'Rantabilite', expenses: 'Depans' },
  categories: { sales: 'Lavant', inventory: 'Envantè', profitability: 'Rantabilite', expenses: 'Depans' },
  priorities: { high: 'Priyorite wo', medium: 'Priyorite mwayen', low: 'Priyorite ba' },
  statuses: { active: 'Aktif', completed: 'Fini', dismissed: 'Mete sou kote' },
  card: {
    findingLabel: 'Konsta ki baze sou done',
    strategyLabel: 'Estrateji rekòmande',
    impactLabel: 'Enpak potansyèl',
    exploreBtn: 'Eksplore estrateji',
    completeBtn: 'Fini',
    dismissBtn: 'Mete sou kote',
    reopenBtn: 'Reaktive',
    completedOn: 'Fini {{date}}',
    dismissedOn: 'Mete sou kote {{date}}',
  },
  feedback: {
    refreshed: 'Analiz opòtinite yo mete ajou.',
    completed: 'Estrateji a make kòm fini.',
    dismissed: 'Rekòmandasyon an deplase nan istwa.',
    reopened: 'Opòtinite a reaktive.',
    cooldownNotice: 'Analiz la te fèt sa pa gen lontan. N ap montre rezilta ki anrejistre yo.',
  },
  states: {
    loading: 'N ap analize done reyèl lavant, envantè ak depans ou yo...',
    errorTitle: 'Nou pa t ka chaje opòtinite kwasans yo',
    errorDesc: 'Verifye koneksyon ou epi eseye ankò.',
    retryBtn: 'Eseye ankò',
    restrictedTitle: 'Pou pwopriyetè ak administratè sèlman',
    restrictedDesc: 'Opòtinite kwasans yo analize maj, lavant total ak depans. Se sèlman pwopriyetè ak administratè ki gen aksè.',
    insufficientTitle: 'Poko gen ase done pou estrateji pèsonalize',
    insufficientDesc: 'Cuadralo Insights pa janm envante konsèy jenerik. Anrejistre operasyon reyèl pou nou detekte opòtinite tout bon.',
    insufficientHintSales: 'Anrejistre omwen 3 lavant konplete pou analize tandans ak tikè mwayen.',
    insufficientHintProducts: 'Ajoute pwodui ak estòk ak pri acha pou evalye wotasyon ak maj.',
    insufficientHintExpenses: 'Anrejistre depans ou yo pou wè ki kote ou ka ekonomize.',
    actionRecordSale: 'Anrejistre lavant',
    actionAddProduct: 'Ajoute pwodui',
    actionRecordExpense: 'Anrejistre depans',
    emptyActiveTitle: 'Operasyon ou an an fòm',
    emptyActiveDesc: 'Pa gen okenn alèt oswa opòtinite an atant kounye a. Mizajou analiz la apre nouvo lavant.',
    emptyFilteredTitle: 'Pa gen opòtinite nan kategori sa a',
    emptyFilteredDesc: 'Pa gen rekòmandasyon aktif pou filtè sa a.',
    clearFilterBtn: 'Wè tout kategori yo',
    emptyHistoryTitle: 'Poko gen istwa',
    emptyHistoryDesc: 'Estrateji ou make kòm fini oswa mete sou kote ap parèt isit la.',
    readOnlyNotice: 'Abònman ou an nan mòd lekti sèlman. Ou ka konsilte rekòmandasyon ki sove yo, men mizajou mande yon plan aktif.',
  },
  periods: {
    last30Days: '30 dènye jou yo',
    last60Days: '60 dènye jou yo',
    vsPrevious30Days: '30 dènye jou yo vs. 30 jou anvan yo',
  },
  engine: {
    salesDropTitle: 'Rekipere bès revni ki sot pase a',
    salesDropFinding: 'Revni ou te desann {{dropPct}}% nan 30 dènye jou yo ({{current}} vs. {{previous}}) ak {{salesCount}} lavant.',
    salesDropStrategy: 'Fè yon pwomosyon kout sou pwodui ki vann plis yo epi tcheke si pa gen mank estòk.',
    salesDropImpact: 'Revni ou ka rekipere',
    salesDropPrompt: 'Ede m fè yon plan aksyon pou rekipere bès {{dropPct}}% nan revni sou 30 jou ({{current}} vs {{previous}}, {{salesCount}} lavant) san fè chanjman otomatik.',

    salesMomentumTitle: 'Pwofite elan pwodui lidè ou yo',
    salesMomentumFinding: 'Revni ou te grandi {{growthPct}}% ({{current}} vs. {{previous}}), ak {{product}} an tèt ({{units}} inite).',
    salesMomentumStrategy: 'Asire estòk {{product}} epi marye li ak pwodui konplemantè pou ogmante tikè mwayen an ({{avgTicket}}).',
    salesMomentumImpact: 'Potansyèl ogmantasyon tikè (+10%)',
    salesMomentumPrompt: 'Revni mwen grandi {{growthPct}}% ({{current}} vs {{previous}}) ak {{product}} an tèt ({{units}} inite, tikè mwayen {{avgTicket}}). Pwopoze yon plan san fè chanjman otomatik.',

    lowMarginTitle: 'Amelyore maj sou {{product}}',
    lowMarginFinding: '{{product}} fè {{revenue}} ({{units}} inite), men maj brit li se sèlman {{marginPct}}% (pri {{price}} vs pri acha {{cost}}).',
    lowMarginStrategy: 'Evalye yon ajisteman pri vè {{targetPrice}} oswa negosye pri acha a pou rive pre 28% maj.',
    lowMarginImpact: 'Pwofi siplemantè estime (30 jou)',
    lowMarginPrompt: 'Analize rantabilite "{{product}}": {{units}} inite pou {{revenue}} ak maj {{marginPct}}% (pri {{price}}, pri acha {{cost}}). Bay opsyon san chanje pri poko.',

    missingCostsTitle: 'Ajoute pri acha pwodui ki vann plis yo',
    missingCostsFinding: '{{count}} pwodui ki vann anpil (tankou {{product}}) poko gen pri acha anrejistre.',
    missingCostsStrategy: 'Antre pri acha yo pou w konnen vrè pwofi chak pwodui.',
    missingCostsPrompt: 'Mwen gen {{count}} gwo pwodui san pri acha (tankou {{product}}). Esplike kijan pou m priyorize sa san fè chanjman.',

    lowRotationTitle: 'Debloke lajan ki nan estòk ki pa vire',
    lowRotationFinding: '{{count}} pwodui (tankou {{product}}) gen {{units}} inite ki pa vann pandan 30 jou, sa ki kenbe {{tiedCapital}}.',
    lowRotationStrategy: 'Fè pakè ak pwodui ki vann vit oswa yon likidasyon tanporè pou rekipere lajan.',
    lowRotationImpact: 'Lajan ki ka rekipere',
    lowRotationPrompt: 'Mwen gen {{count}} pwodui ki pa vire (tankou {{product}}) ak {{units}} inite ak {{tiedCapital}} bloke sou 30 jou. Fè yon plan likidasyon san chanjman otomatik.',

    expenseSpikeTitle: 'Kontwole ogmantasyon depans nan {{category}}',
    expenseSpikeFinding: 'Depans nan {{category}} monte {{increasePct}}% nan 30 jou ({{current}} vs. {{previous}}).',
    expenseSpikeStrategy: 'Revize fakti resan {{category}}, konpare founisè epi mete yon limit chak mwa.',
    expenseSpikeImpact: 'Ekonomi potansyèl',
    expenseSpikePrompt: 'Depans nan "{{category}}" monte {{increasePct}}% nan 30 jou ({{current}} vs {{previous}}). Ede m redui depans san chanje dosye yo.',

    expenseRatioTitle: 'Redui pwa depans yo sou revni ou',
    expenseRatioFinding: 'Depans ({{expenses}}) te pran {{ratioPct}}% nan revni nèt ({{netRevenue}}) sou 30 jou, sitou nan {{category}} ({{categoryAmount}}).',
    expenseRatioStrategy: 'Negosye {{category}} epi tcheke depans chak mwa ki pa esansyèl.',
    expenseRatioImpact: 'Ekonomi estime (15%)',
    expenseRatioPrompt: 'Depans ({{expenses}}) reprezante {{ratioPct}}% revni nèt ({{netRevenue}}) nan 30 jou, sitou {{category}} ({{categoryAmount}}). Pwopoze yon plan san fè chanjman.',

    crossSellPairTitle: 'Kreye yon pakè ak {{productA}} ak {{productB}}',
    crossSellPairFinding: '{{productA}} ak {{productB}} te vann ansanm {{pairCount}} fwa nan 60 dènye jou yo.',
    crossSellPairStrategy: 'Ofri yon pakè ak 5%–8% avantaj nan kès pou ogmante valè acha yo.',
    crossSellPairImpact: 'Revni siplemantè estime (30 jou)',
    crossSellPairPrompt: '"{{productA}}" ak "{{productB}}" vann ansanm {{pairCount}} fwa nan 60 jou. Ede m kreye yon pakè rantab san chanje katalòg la.',

    crossSellAnchorTitle: 'Pouse lavant kwaze ak {{product}}',
    crossSellAnchorFinding: '{{product}} te nan {{ordersCount}} lavant nan 60 jou, men {{soloPct}}% te gen yon sèl atik.',
    crossSellAnchorStrategy: 'Pwopoze yon pwodui konplemantè abòdab chak fwa yon kliyan achte {{product}}.',
    crossSellAnchorImpact: 'Revni siplemantè potansyèl (15%)',
    crossSellAnchorPrompt: '"{{product}}" parèt nan {{ordersCount}} lavant nan 60 jou e {{soloPct}}% te yon sèl atik. Sijere pwodui konplemantè san fè chanjman.',

    restockTitle: 'Reapwovizyone {{product}} anvan ou pèdi lavant',
    restockOutOfStockFinding: '{{product}} fini nan estòk alòske li vann {{velocity}} inite/jou ({{units}} inite nan 30 jou).',
    restockLowCoverFinding: '{{product}} gen sèlman {{stock}} inite ki rete (~{{daysLeft}} jou kouvèti a {{velocity}} inite/jou).',
    restockStrategy: 'Planifye yon kòmand priyoritè omwen {{reorderQty}} inite pou kouvri 3 semèn.',
    restockImpact: 'Revni an danje (14 jou)',
    restockPrompt: '"{{product}}" gen {{stock}} inite ak vitès {{velocity}} inite/jou ({{units}} inite nan 30 jou). Ede m prepare yon plan reapwovizyònman ({{reorderQty}} inite) san chanje estòk.',

    demandPeakTitle: 'Pwofite pik demann {{peakDay}}',
    demandPeakFinding: '{{peakDay}} fè an mwayèn {{peakAvg}} ({{ratio}}× yon jou nòmal), alòske {{slowDay}} fè {{slowAvg}}.',
    demandPeakStrategy: 'Prepare estòk ak ekip pou {{peakDay}} epi teste pwomosyon pou {{slowDay}}.',
    demandPeakImpact: 'Revni siplemantè (+25% nan {{slowDay}})',
    demandPeakPrompt: 'Nan 60 jou, pik lavant mwen se {{peakDay}} (mwayèn {{peakAvg}}) e jou ki pi kalm se {{slowDay}} ({{slowAvg}}). Fè yon plan pou toude jou yo san fè chanjman.',

    lossVoidTitle: 'Redui to lavant ki anile yo',
    lossVoidFinding: '{{voidCount}} lavant ({{voidRatePct}}%) ki vo {{voidTotal}} te anile nan 30 dènye jou yo.',
    lossVoidStrategy: 'Revize rezon anilasyon yo ak ekip la epi verifye panye a anvan peman.',
    lossVoidImpact: 'Valè total lavant anile',
    lossVoidPrompt: 'Mwen te gen {{voidCount}} lavant anile ({{voidRatePct}}%) pou {{voidTotal}} nan 30 jou. Ede m mete kontwòl prevantif san chanje dosye.',

    lossShrinkageTitle: 'Verifye sòti manyèl ak pèt envantè',
    lossShrinkageFinding: '{{removalCount}} sòti manyèl retire {{units}} inite (valè {{lossValue}}), sitou sou {{product}}.',
    lossShrinkageStrategy: 'Fè kontaj siklik chak semèn sou pwodui sa yo epi mande rezon ekri.',
    lossShrinkageImpact: 'Valè envantè ki retire',
    lossShrinkagePrompt: 'Te gen {{removalCount}} sòti manyèl pou {{units}} inite ({{lossValue}}), sitou "{{product}}". Fè yon plan prevansyon pèt san chanje estòk.',

    lossDiscountTitle: 'Kontwole enpak rabè yo sou maj ou',
    lossDiscountFinding: 'Rabè yo totalize {{discountTotal}} nan 30 jou, sa vle di {{discountPct}}% lavant brit yo.',
    lossDiscountStrategy: 'Mete règ rabè klè pa volim oswa pakè olye rabè san kontwòl.',
    lossDiscountImpact: 'Rabè yo bay nan 30 jou',
    lossDiscountPrompt: 'Rabè yo rive {{discountTotal}} nan 30 jou ({{discountPct}}% lavant brit). Ede m kreye yon politik rabè ki pi rantab san chanje paramèt yo.',
  },
};

export const growthInsightsTranslations: Record<AccountLanguage, GrowthInsightsDictionary> = {
  es,
  en,
  pt,
  fr,
  it,
  de,
  nl,
  ht,
};
