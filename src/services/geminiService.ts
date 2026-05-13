import { GoogleGenAI, Type } from "@google/genai";
import { Part } from "../types";

let currentApiKey = process.env.GEMINI_API_KEY || '';

// ==================== FUNÇÃO AUXILIAR ====================
const getErrorMessage = (error: unknown): string => {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') return JSON.stringify(error);
  return 'Erro desconhecido';
};

const parseAIJson = <T>(text: string): T | null => {
  const normalize = (payload: string): string => {
    return payload
      .replace(/\r?\n/g, ' ')
      .replace(/\u2018|\u2019|\u201C|\u201D/g, '"')
      .replace(/```(?:json)?\s*([\s\S]*?)```/gi, '$1')
      .replace(/(['"])?([a-zA-Z0-9_]+)\1\s*:/g, '"$2":')
      .replace(/,\s*([}\]])/g, '$1')
      .trim();
  };

  const extractJsonPayload = (payload: string): string => {
    const codeBlockMatch = payload.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (codeBlockMatch && codeBlockMatch[1]) return codeBlockMatch[1].trim();

    const firstObject = payload.indexOf('{');
    const lastObject = payload.lastIndexOf('}');
    const firstArray = payload.indexOf('[');
    const lastArray = payload.lastIndexOf(']');

    if (firstObject >= 0 && lastObject > firstObject) {
      return payload.slice(firstObject, lastObject + 1).trim();
    }

    if (firstArray >= 0 && lastArray > firstArray) {
      return payload.slice(firstArray, lastArray + 1).trim();
    }

    return payload;
  };

  const payload = extractJsonPayload(text);

  try {
    return JSON.parse(payload) as T;
  } catch {
    try {
      return JSON.parse(normalize(payload)) as T;
    } catch {
      return null;
    }
  }
};

const parsePriceValue = (value: unknown): number | null => {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[^0-9.,]/g, '').replace(/\./g, '').replace(/,/, '.');
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
};

const normalizePriceType = (value: unknown): 'unidade' | 'jogo' | 'kit' | 'litro' | null => {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized.includes('jogo')) return 'jogo';
  if (normalized.includes('kit')) return 'kit';
  if (normalized.includes('litro')) return 'litro';
  return 'unidade';
};

// ==================== SERVIÇO PRINCIPAL ====================
export const geminiService = {
  setApiKey: (key: string) => {
    currentApiKey = key;
  },

  getAI: () => {
    return new GoogleGenAI({ apiKey: currentApiKey });
  },

  // ==================== RESEARCH PART ====================
  researchPart: async (partName: string, vehicleModel: string): Promise<{ 
    isAmbiguous: boolean; 
    suggestions?: string[]; 
    part?: Partial<Part> 
  }> => {
    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",                    // ← Modelo atualizado
        contents: `Analise a seguinte peça automotiva: "${partName}" para o veículo "${vehicleModel}".
        
        Se o nome for genérico e existirem várias variações (ex: "vidro", "lâmpada", "parafuso", "pneu"), retorne "isAmbiguous: true" e uma lista de sugestões específicas em "suggestions".
        
        Se for uma peça específica, retorne "isAmbiguous: false" e os detalhes da peça em "part".
        - Na "description", especifique claramente se a peça é vendida individualmente ou se o conjunto costuma ter uma quantidade específica (ex: "Jogo de 4 pistões").
        
        Importante: Use PORTUGUÊS (Brasil).`,
      });

      const payload = response.text || response.data || '';
      if (!payload) return { isAmbiguous: false };
      const parsed = parseAIJson<{ isAmbiguous: boolean; suggestions?: string[]; part?: Partial<Part> }>(payload);
      return parsed || { isAmbiguous: false };
    } catch (error) {
      console.error("Gemini Research Error:", error);
      throw error;
    }
  },

  // ==================== SEARCH VEHICLE IMAGE ====================
  searchVehicleImage: async (vehicleModel: string): Promise<string | null> => {
    try {
      const ai = geminiService.getAI();
      const prompt = `Encontre uma foto oficial de fábrica ou uma imagem de catálogo da época do veículo: "${vehicleModel}".
      Prioridades:
      1. Foto lateral 3/4 do carro (melhor ângulo)
      2. Imagem de alta qualidade, preferencialmente da montadora (Honda, Toyota, etc.)
      3. Versão correta do ano (ex: 2003/2004)
      4. Evite fotos modificadas, rebaixadas, de leilão ou de evento de corrida.

      Retorne APENAS o link direto da imagem mais adequada. Se não encontrar imagem boa, retorne "null".`;

      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          tools: [{ googleSearch: { searchTypes: { webSearch: {} } } }]
        }
      });

      const raw = (response.text || response.data || '').trim();
      if (!raw || raw.toLowerCase() === 'null') return null;

      const cleaned = raw.replace(/^["'`\s]+|["'`\s]+$/g, '');
      if (/^https?:\/\/.+\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i.test(cleaned)) {
        return cleaned;
      }

      const urlMatch = cleaned.match(/https?:\/\/.+?\.(?:jpg|jpeg|png|webp|gif)(?:\?[^\s]*)?/i);
      if (urlMatch) return urlMatch[0];

      return null;
    } catch (error) {
      console.error("Gemini Image Search Error:", error);
      return null;
    }
  },

  // ==================== SEARCH VEHICLE BY PLATE API (OPTIONAL) ====================
  searchVehicleByPlateAPI: async (plate: string, apiKey?: string, deviceToken?: string): Promise<any | null> => {
    if (!plate || !apiKey) return null;
    try {
      const response = await fetch(`https://gateway.apibrasil.io/api/v2/vehicles/dados`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(deviceToken ? { DeviceToken: deviceToken } : {}),
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({ placa: plate })
      });

      if (!response.ok) {
        console.warn('Plate API returned status', response.status);
        return null;
      }

      return await response.json();
    } catch (error) {
      console.error('Plate API Request Error:', error);
      return null;
    }
  },

  searchVehicleByPlateViaHost: async (plate: string, host?: string): Promise<{
    name?: string;
    model?: string;
    year?: string;
    fipeValue?: number;
    imageUrl?: string;
    brandLogoUrl?: string;
    success: boolean;
    message?: string;
  }> => {
    if (!plate || !host) {
      return { success: false, message: 'Host de API de placa não configurado' };
    }

    const baseUrl = host.trim().replace(/\/+$/, '');
    const parsePayload = (payload: any) => {
      if (!payload || typeof payload !== 'object') return null;
      const data = payload.veiculo || payload;
      const name = data.marca || data.brand || data.make || data.manufacturer || '';
      const model = data.modelo || data.model || '';
      const year = [data.ano || data.year, data.anoModelo || data.yearModel].filter(Boolean).join('/');
      if (!name && !model && !year) return null;
      return {
        name,
        model,
        year,
        imageUrl: data.foto || data.imageUrl || data.image,
        brandLogoUrl: data.logo || data.brandLogoUrl,
        success: true
      };
    };

    const requestOptions = async (url: string, options: RequestInit) => {
      try {
        const response = await fetch(url, options);
        if (!response.ok) return { ok: false, payload: null as any };
        const payload = await response.json();
        return { ok: true, payload };
      } catch (error) {
        console.warn('Plate host request failed:', error);
        return { ok: false, payload: null as any };
      }
    };

    const candidates = [
      { url: `${baseUrl}/api/plates/${plate}`, options: { method: 'GET', headers: { 'Content-Type': 'application/json' } } },
      { url: `${baseUrl}/consultar-placa`, options: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ placa: plate, plate }) } },
      { url: `${baseUrl}/plates`, options: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ placa: plate, plate }) } }
    ];

    for (const candidate of candidates) {
      const result = await requestOptions(candidate.url, candidate.options);
      if (!result.ok) continue;
      const parsed = parsePayload(result.payload);
      if (parsed) return parsed;
    }

    return { success: false, message: 'Não foi possível consultar o host de placa' };
  },

  searchVehicleByPlateSinesp: async (plate: string): Promise<{
    name?: string;
    model?: string;
    year?: string;
    fipeValue?: number;
    imageUrl?: string;
    brandLogoUrl?: string;
    success: boolean;
    message?: string;
  }> => {
    const endpoints = [
      {
        url: 'https://sinesp.cetsp.com.br/api/consultar-placa',
        method: 'POST',
        body: { placa: plate }
      },
      {
        url: 'https://plataforma.senatran.serpro.gov.br/sinesp-vinculador/api/consultar-placa',
        method: 'POST',
        body: { placa: plate }
      },
      {
        url: 'https://api.sinesp.godetran.com.br/api/v1/plates/search',
        method: 'POST',
        body: { plate }
      }
    ];

    const parseResponse = (data: any): any | null => {
      if (!data || typeof data !== 'object') return null;

      const vehicle = data.veiculo || data.vehicle || data.data || data;
      if (!vehicle) return null;

      const hasValidFields = vehicle.marca || vehicle.brand || vehicle.modelo || vehicle.model || vehicle.placa || vehicle.plate;
      if (!hasValidFields) return null;

      return {
        name: vehicle.marca || vehicle.brand || vehicle.make || '',
        model: vehicle.modelo || vehicle.model || '',
        year: vehicle.ano || vehicle.year || vehicle.anoModelo || vehicle.yearModel || '',
        imageUrl: vehicle.foto || vehicle.image || vehicle.imageUrl || undefined,
        brandLogoUrl: vehicle.logo || vehicle.brandLogoUrl || undefined,
        success: true
      };
    };

    for (const endpoint of endpoints) {
      try {
        const response = await fetch(endpoint.url, {
          method: endpoint.method,
          headers: {
            'Content-Type': 'application/json',
            'Accept': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
          },
          body: JSON.stringify(endpoint.body)
        });

        console.log(`[SINESP] ${endpoint.url} - Status: ${response.status}`);

        if (response.ok) {
          const data = await response.json();
          console.log('[SINESP] Response:', data);

          const result = parseResponse(data);
          if (result) {
            return result;
          }

          if (data.mensagem) {
            console.log('[SINESP] Mensagem:', data.mensagem);
            return { success: false, message: data.mensagem };
          }
        } else {
          const text = await response.text().catch(() => '');
          console.warn(`[SINESP] Status ${response.status}: ${text.substring(0, 200)}`);
        }
      } catch (error) {
        console.warn(`[SINESP] Erro ao consultar ${endpoint.url}:`, error);
      }
    }

    return { success: false, message: 'Não foi possível consultar SINESP' };
  },

  // ==================== SEARCH VEHICLE BY PLATE ====================
  searchVehicleByPlate: async (plate: string, externalApiKey?: string, externalApiDeviceToken?: string, externalApiHost?: string): Promise<{
    name?: string;
    model?: string;
    year?: string;
    fipeValue?: number;
    imageUrl?: string;
    brandLogoUrl?: string;
    success: boolean;
    message?: string;
  }> => {
    const formattedPlate = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!formattedPlate || formattedPlate.length !== 7) {
      return { success: false, message: 'Placa inválida' };
    }

    if (externalApiKey) {
      const apiResult = await geminiService.searchVehicleByPlateAPI(formattedPlate, externalApiKey, externalApiDeviceToken);
      const payload = apiResult?.veiculo || apiResult;
      if (payload?.placa || payload?.plate) {
        return {
          name: payload?.marca || payload?.brand || '',
          model: payload?.modelo || payload?.model || '',
          year: [payload?.ano || payload?.year, payload?.anoModelo || payload?.yearModel].filter(Boolean).join('/'),
          fipeValue: parsePriceValue(payload?.valorFipe || payload?.fipeValue || payload?.price) ?? undefined,
          imageUrl: payload?.foto || payload?.imageUrl,
          brandLogoUrl: payload?.logo || payload?.brandLogoUrl,
          success: true
        };
      }
    }

    if (externalApiHost) {
      const hostResult = await geminiService.searchVehicleByPlateViaHost(formattedPlate, externalApiHost);
      if (hostResult.success) {
        return hostResult;
      }
    }

    const sinespResult = await geminiService.searchVehicleByPlateSinesp(formattedPlate);
    if (sinespResult.success) {
      return sinespResult;
    }

    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Você é um especialista em veículos brasileiros com acesso a bancos de dados públicos de placas.
        
TAREFA: Consulte a placa MERCOSUL/CONVENCIONAL "${formattedPlate}" e extraia os dados do veículo.

INSTRUÇÕES CRÍTICAS:
1. Utilize sites públicos brasileiros de consulta de placas (SINESP, Detetive Veicular, InfoSimples, etc)
2. Retorne APENAS um JSON válido (sem markdown, sem explicações)
3. Preencha todos os campos disponíveis

FORMATO OBRIGATÓRIO:
{
  "name": "Marca do veículo (ex: Honda, Fiat, Toyota, Volkswagen, Chevrolet)",
  "model": "Modelo completo (ex: Fit LX 1.4, Strada CD 1.8 Flex, Corolla GLi 1.8)",
  "year": "Ano/Ano (ex: 2003/2004, 2020/2021)",
  "imageUrl": "URL de foto oficial/catálogo da marca (campo opcional)",
  "success": true
}

SE NÃO ENCONTRAR:
{
  "success": false,
  "message": "Placa não encontrada em bases públicas"
}

EXEMPLOS ESPERADOS:
- Placa: ABC1234 → {"name": "Honda", "model": "Fit LX 1.4 16V", "year": "2003/2004", "success": true}
- Placa inválida → {"success": false, "message": "Placa não encontrada"}
        `,
        config: {
          tools: [{ googleSearch: { searchTypes: { webSearch: {} } } }]
        }
      });

      const payload = response.text || response.data || '';
      if (!payload) {
        return { success: false, message: 'Placa não encontrada' };
      }

      const parsed = parseAIJson<{ name?: string; model?: string; year?: string; fipeValue?: number; imageUrl?: string; brandLogoUrl?: string; success?: boolean; message?: string }>(payload);
      if (!parsed || parsed.success === false) {
        return { success: false, message: parsed?.message || 'Placa não encontrada' };
      }

      return {
        name: parsed.name || '',
        model: parsed.model || '',
        year: parsed.year || '',
        fipeValue: parsed.fipeValue,
        imageUrl: parsed.imageUrl,
        brandLogoUrl: parsed.brandLogoUrl,
        success: true
      };
    } catch (error) {
      console.error("Erro na busca por placa:", error);
      return {
        success: false,
        message: "Não foi possível identificar o veículo com esta placa."
      };
    }
  },

  // ==================== SEARCH VEHICLE BY PLATE WITH GEMINI ====================
  searchVehicleByPlateGemini: async (plate: string): Promise<{
    name: string;
    model: string;
    year: string;
    success: boolean;
    message?: string;
    imageUrl?: string;
  }> => {
    const cleanPlate = plate.toUpperCase().replace(/[^A-Z0-9]/g, '');

    if (cleanPlate.length < 7) {
      return { success: false, message: "Placa inválida", name: "", model: "", year: "" };
    }

    const prompt = `
      Você é um especialista em veículos brasileiros. 
      Consulte a placa "${cleanPlate}" e retorne APENAS um JSON válido com os dados do veículo.

      Formato obrigatório:
      {
        "name": "Marca (ex: Honda, Fiat, Volkswagen)",
        "model": "Modelo completo (ex: Fit LX 1.4 16V)",
        "year": "Ano/Ano (ex: 2003/2004)",
        "imageUrl": "link de uma foto oficial ou propaganda da época (se possível)",
        "success": true
      }

      Se não conseguir dados confiáveis, retorne:
      { "success": false, "message": "Placa não encontrada ou sem dados disponíveis" }
    `;

    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: prompt,
        config: {
          tools: [{ googleSearch: { searchTypes: { webSearch: {} } } }]
        }
      });

      // Limpeza do JSON
      let jsonStr = (response.text || response.data || '').replace(/```json|```/g, '').trim();
      const data = JSON.parse(jsonStr);

      return {
        name: data.name || '',
        model: data.model || '',
        year: data.year || '',
        imageUrl: data.imageUrl || undefined,
        success: data.success !== false
      };

    } catch (error) {
      console.error("Erro na consulta por placa:", error);
      return {
        success: false,
        message: "Não foi possível consultar esta placa no momento.",
        name: "",
        model: "",
        year: ""
      };
    }
  },

  // ==================== ESTIMATE PART PRICE ====================
  estimatePartPrice: async (partName: string, vehicleModel: string): Promise<{ 
    estimatedPrice: number; 
    priceType: 'unidade' | 'jogo' | 'kit' | 'litro'; 
    unitsPerSet?: number 
  } | null> => {
    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Estime o preço de mercado brasileiro para a peça "${partName}" do veículo "${vehicleModel}".
        Retorne APENAS um objeto JSON válido com os campos:
        - "estimatedPrice" (número, valor em reais sem símbolo)
        - "priceType" (string: 'unidade', 'jogo', 'kit' ou 'litro')
        - "unitsPerSet" (número, OPCIONAL)
        Não inclua nenhum texto adicional fora do JSON.
        Considere marcas de reposição ou originais de boa qualidade.`,
        config: {
          tools: [{ googleSearch: { searchTypes: { webSearch: {} } } }]
        }
      });

      const payload = response.text || response.data || '';
      if (!payload) return null;

      const parsed = parseAIJson<Record<string, unknown>>(payload);
      if (!parsed) return null;

      const estimatedPrice = parsePriceValue(parsed.estimatedPrice ?? parsed.price ?? parsed.valor ?? parsed.estimated_price);
      const priceType = normalizePriceType(parsed.priceType ?? parsed.type ?? parsed.price_type ?? parsed.unitType ?? parsed.unidade);
      const unitsPerSetValue = parsed.unitsPerSet ?? parsed.units_per_set;
      const unitsPerSet = unitsPerSetValue !== undefined && unitsPerSetValue !== null ? Number(unitsPerSetValue) : undefined;

      if (estimatedPrice === null) return null;

      return {
        estimatedPrice,
        priceType: priceType || 'unidade',
        unitsPerSet: Number.isFinite(unitsPerSet || 0) ? unitsPerSet : undefined
      };
    } catch (error) {
      const errorMsg = getErrorMessage(error);
      console.error("Gemini Price Estimate Error:", error);
      
      if (typeof window !== 'undefined') {
        (window as any).lastGeminiPriceError = errorMsg;
      }
      
      return null;
    }
  },

  // ==================== SIMULATE MAINTENANCE ====================
  simulateMaintenance: async (vehicleModel: string, mileage: number): Promise<{
    recommendations: {
      partName: string;
      action: string;
      reason: string;
      estimatedCost: number;
      urgency: 'baixa' | 'media' | 'alta';
    }[]
  }> => {
    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Gere um plano de manutenção preventiva para o veículo "${vehicleModel}" ao atingir ${mileage} km.
        Baseie-se no manual técnico padrão para este tipo de veículo.
        Retorne APENAS um objeto JSON com o formato:
        {
          "recommendations": [
             {"partName": "...", "action": "...", "reason": "...", "estimatedCost": 0, "urgency": "baixa"}
          ]
        }
        Use apenas os valores exigidos e nenhuma explicação adicional.
        Retorne em PORTUGUÊS (Brasil).`,
        config: {
          tools: [{ googleSearch: { searchTypes: { webSearch: {} } } }]
        }
      });

      const payload = response.text || response.data || '';
      if (!payload) return { recommendations: [] };
      const parsed = parseAIJson<{ recommendations: Array<{ partName: string; action: string; reason: string; estimatedCost: number; urgency: 'baixa' | 'media' | 'alta' }> }>(payload);
      return parsed || { recommendations: [] };
    } catch (error) {
      console.error("Gemini Maintenance Simulation Error:", error);
      return { recommendations: [] };
    }
  },

  // ==================== SIMULATE MAINTENANCE FROM MANUAL ====================
  simulateMaintenanceFromManual: async (
    vehicleModel: string,
    mileage: number,
    manualContext?: { maintenanceSchedule?: Array<{ mileage: number; items: string[] }> }
  ): Promise<{
    recommendations: {
      partName: string;
      action: string;
      reason: string;
      estimatedCost: number;
      urgency: 'baixa' | 'media' | 'alta';
      fromManual?: boolean;
    }[]
  }> => {
    try {
      // If manual has maintenance schedule, use it
      if (manualContext?.maintenanceSchedule && manualContext.maintenanceSchedule.length > 0) {
        const relevantSchedules = manualContext.maintenanceSchedule.filter(
          s => s.mileage <= mileage && s.mileage > (mileage - 10000)
        );

        if (relevantSchedules.length > 0) {
          const allItems = relevantSchedules.flatMap(s => s.items);
          
          const ai = geminiService.getAI();
          const response = await ai.models.generateContent({
            model: "gemini-2.5-flash",
            contents: `Para o veículo "${vehicleModel}" aos ${mileage} km, o manual recomenda: ${allItems.join(', ')}.
            
            Gere estimativas de custo e urgência para cada item. Retorne APENAS um JSON com este formato:
            {
              "recommendations": [
                 {"partName": "item", "action": "ação", "reason": "motivo do manual", "estimatedCost": número, "urgency": "urgência"}
              ]
            }
            
            Valores estimados em reais, mercado brasileiro. Sem texto adicional.`,
            config: {
              tools: [{ googleSearch: { searchTypes: { webSearch: {} } } }]
            }
          });

          const payload = response.text || response.data || '';
          const parsed = parseAIJson<{ recommendations: Array<{ partName: string; action: string; reason: string; estimatedCost: number; urgency: 'baixa' | 'media' | 'alta' }> }>(payload);
          
          if (parsed?.recommendations) {
            return {
              recommendations: parsed.recommendations.map(r => ({
                ...r,
                fromManual: true
              }))
            };
          }
        }
      }

      // Fallback: use generic maintenance simulation
      return await geminiService.simulateMaintenance(vehicleModel, mileage);
    } catch (error) {
      console.error("Gemini Maintenance from Manual Error:", error);
      return { recommendations: [] };
    }
  },

  // ==================== OUTRAS FUNÇÕES (mantidas e melhoradas) ====================
  getVehicleManualInfo: async (vehicleModel: string): Promise<string> => {
    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Gere um resumo técnico detalhado do manual do proprietário para o veículo "${vehicleModel}". 
        Inclua: especificações de fluidos (óleo motor, arrefecimento, freio), pressões de pneus, torques comuns, e principais intervalos de manutenção.
        Formate como Markdown legível.
        Use ferramentas de busca para garantir a precisão dos dados para este modelo específico.
        Retorne em PORTUGUÊS (Brasil).`,
        config: {
          tools: [{ googleSearch: { searchTypes: { webSearch: {} } } }]
        }
      });
      return response.text || "Não foi possível recuperar as informações do manual no momento.";
    } catch (error) {
      console.error("Gemini Manual Info Error:", error);
      return "Erro ao carregar manual técnico.";
    }
  },

  extractTechnicalInfoFromPDF: async (pdfBase64: string, vehicleModel: string): Promise<string> => {
    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: [
          {
            inlineData: {
              mimeType: "application/pdf",
              data: pdfBase64,
            },
          },
          {
            text: `Analise este manual em PDF para o veículo "${vehicleModel}". 
            Extraia todas as informações técnicas relevantes, especialmente:
            1. Especificações de fluidos e capacidades.
            2. Tabela de manutenção periódica.
            3. Torques de aperto e ajustes finos.
            4. Informações sobre modificações se presentes no documento.
            
            Formate como Markdown profissional e detalhado. Retorne em PORTUGUÊS (Brasil).`,
          },
        ],
      });
      return response.text || "Não foi possível extrair texto do PDF.";
    } catch (error) {
      console.error("Gemini PDF Extraction Error:", error);
      return "Erro ao processar o arquivo PDF.";
    }
  },

  chatWithManual: async (question: string, context: string, vehicleModel: string): Promise<string> => {
    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Você é um mecânico especialista assistente. Responda à pergunta do usuário sobre o veículo "${vehicleModel}".
        Contexto extraído do manual técnico:
        ---
        ${context}
        ---
        Pergunta: ${question}
        
        Responda de forma clara, objetiva e em PORTUGUÊS (Brasil).`,
      });
      return response.text || "Desculpe, não consegui processar sua pergunta.";
    } catch (error) {
      console.error("Gemini Chat Error:", error);
      return "Erro na comunicação com a IA.";
    }
  },

  fetchFipeValue: async (vehicleName: string, model: string, year: string): Promise<number> => {
    try {
      const ai = geminiService.getAI();
      const response = await ai.models.generateContent({
        model: "gemini-2.5-flash",
        contents: `Estime o valor atual de mercado (Tabela FIPE) para o veículo: ${vehicleName} ${model} ano ${year}. 
        Retorne APENAS um objeto JSON com o campo "price" (número).`,
      });
      const payload = response.text || response.data || '';
      if (!payload) return 0;
      const resData = parseAIJson<{ price?: number }>(payload);
      return resData?.price || 0;
    } catch (error) {
      console.error("Fipe Update Error:", error);
      return 0;
    }
  }
};