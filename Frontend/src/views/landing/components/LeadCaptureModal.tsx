import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { X, Send, CheckCircle2, MessageCircle, Building2, Phone, User } from 'lucide-react';
import { websiteApi } from '../../../api/website';
import { EASE_IN_OUT, tapPress } from './motionConfig';

interface LeadCaptureModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialPlan?: string;
  whatsappNumber?: string;
  isPreview?: boolean;
}

export const LeadCaptureModal: React.FC<LeadCaptureModalProps> = ({
  isOpen,
  onClose,
  initialPlan,
  whatsappNumber = '244923000000',
  isPreview,
}) => {
  const [name, setName] = useState('');
  const [company, setCompany] = useState('');
  const [nif, setNif] = useState('');
  const [phone, setPhone] = useState('');
  const [province, setProvince] = useState('Luanda');
  const [interest, setInterest] = useState(initialPlan || 'Demonstração do Kudiba ERP');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (initialPlan) setInterest(initialPlan);
  }, [initialPlan]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPreview) {
      await websiteApi.submitPublicLead({
        kind: 'DEMO',
        name: name.trim() || undefined,
        company: company.trim() || undefined,
        nif: nif.trim() || undefined,
        phone: phone.trim() || undefined,
        province,
        interest: interest.trim() || undefined,
      });
    }
    setSubmitted(true);
  };

  const handleOpenWhatsApp = () => {
    const cleanNumber = whatsappNumber.replace(/\D/g, '') || '244923000000';
    const text = encodeURIComponent(
      `*Olá, equipa Kudiba ERP!*\n\nQuero saber mais sobre o Kudiba ERP.\n\n*Nome:* ${name || 'Não informado'}\n*Empresa:* ${company || 'Não informada'}\n*NIF:* ${nif || 'Não informado'}\n*Telemóvel:* ${phone || 'Não informado'}\n*Província:* ${province}\n*Interesse:* ${interest}`
    );
    window.open(`https://wa.me/${cleanNumber}?text=${text}`, '_blank');
  };

  const resetAndClose = () => {
    setSubmitted(false);
    onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: EASE_IN_OUT }}
          onClick={resetAndClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.26, ease: EASE_IN_OUT }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 p-6 dark:border-slate-800">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-extrabold text-slate-900 dark:text-white">
                    {submitted ? 'Pedido enviado!' : 'Fale com a nossa equipa'}
                  </span>
                  <span className="rounded-lg bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    Kudiba ERP
                  </span>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Mostramos como funciona ou enviamos uma proposta em Kwanzas.
                </p>
              </div>
              <button
                type="button"
                onClick={resetAndClose}
                className="rounded-full p-2 text-slate-400 transition-colors duration-200 ease-in-out hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6">
              {submitted ? (
                <div className="space-y-4 py-4 text-center">
                  <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                    <CheckCircle2 className="h-10 w-10" />
                  </div>
                  <h4 className="text-xl font-extrabold text-slate-900 dark:text-white">Obrigado!</h4>
                  <p className="mx-auto max-w-sm text-sm text-slate-600 dark:text-slate-300">
                    Já recebemos o seu contacto e vamos ligar em breve. Se preferir falar agora, abra o WhatsApp:
                  </p>
                  <motion.button
                    type="button"
                    whileHover={{ y: -2 }}
                    whileTap={tapPress}
                    transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                    onClick={handleOpenWhatsApp}
                    className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3.5 text-sm font-bold text-white shadow-md transition-colors duration-300 ease-in-out hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                  >
                    <MessageCircle className="h-5 w-5" />
                    <span>Falar no WhatsApp agora</span>
                  </motion.button>
                  <button
                    type="button"
                    onClick={resetAndClose}
                    className="mx-auto mt-2 block text-xs text-slate-400 underline hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    Fechar
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      O seu nome *
                    </label>
                    <div className="relative">
                      <User className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                      <input
                        type="text"
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Ex: António Ferreira"
                        className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 transition-colors duration-200 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Empresa *
                      </label>
                      <div className="relative">
                        <Building2 className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                        <input
                          type="text"
                          required
                          value={company}
                          onChange={(e) => setCompany(e.target.value)}
                          placeholder="Nome da empresa"
                          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 transition-colors duration-200 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        NIF (Opcional)
                      </label>
                      <input
                        type="text"
                        value={nif}
                        onChange={(e) => setNif(e.target.value)}
                        placeholder="Ex: 5001994999"
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 transition-colors duration-200 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Telemóvel / WhatsApp *
                      </label>
                      <div className="relative">
                        <Phone className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="+244 923 000 000"
                          className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 transition-colors duration-200 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                        Província *
                      </label>
                      <select
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 transition-colors duration-200 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                      >
                        <option value="Luanda">Luanda</option>
                        <option value="Benguela">Benguela</option>
                        <option value="Huambo">Huambo</option>
                        <option value="Huíla">Huíla</option>
                        <option value="Cabinda">Cabinda</option>
                        <option value="Cuanza Sul">Cuanza Sul</option>
                        <option value="Outra Província">Outra Província</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700 dark:text-slate-300">
                      O que precisa?
                    </label>
                    <input
                      type="text"
                      value={interest}
                      onChange={(e) => setInterest(e.target.value)}
                      placeholder="Ex: Faturação & POS, Farmácia, Plano PME"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 transition-colors duration-200 focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                    />
                  </div>

                  <div className="pt-2">
                    <motion.button
                      type="submit"
                      whileHover={{ y: -2 }}
                      whileTap={tapPress}
                      transition={{ duration: 0.22, ease: EASE_IN_OUT }}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3.5 text-sm font-bold text-white shadow-md transition-colors duration-300 ease-in-out hover:bg-emerald-800 dark:bg-emerald-600 dark:hover:bg-emerald-500"
                    >
                      <Send className="h-4 w-4" />
                      <span>Pedir contacto</span>
                    </motion.button>
                  </div>

                  <p className="pt-1 text-center text-[11px] text-slate-400 dark:text-slate-500">
                    Os seus dados estão protegidos e são usados apenas para responder ao seu pedido.
                  </p>
                </form>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
