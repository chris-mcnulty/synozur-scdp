import { useState, useEffect } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Link, useSearch } from "wouter";
import { Layout } from "@/components/layout/layout";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { useAuth } from "@/hooks/use-auth";
import { DetailedUnbilledItems } from "@/components/billing/detailed-unbilled-items";
import { PaymentStatusDialog } from "@/components/billing/payment-status-dialog";
import { TimeEntryManagement } from "@/components/billing/time-entry-management";
import { 
  Plus, 
  FileText, 
  Download, 
  DollarSign, 
  Clock, 
  Receipt,
  CheckCircle,
  AlertCircle,
  Filter,
  Calendar,
  Building,
  FolderOpen,
  Lock,
  Users,
  CreditCard,
  Layers,
  Trash2,
  Search,
  ChevronLeft,
  ChevronRight,
  Loader2,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { getTodayBusinessDate, formatBusinessDate } from "@/lib/date-utils";
import { downloadFile } from "@/lib/download";
import { queryClient, apiRequest } from "@/lib/queryClient";
import type { UnbilledItemsResponse } from "@shared/schema";

interface InvoiceBatchData {
  id: string;
  batchId: string;
  startDate: string;
  endDate: string;
  month?: string; // For backward compatibility
  clientName: string;
  projectCount: number;
  clientCount?: number; // Number of clients in the batch
  clientNames?: string[]; // Names of clients if <= 3
  projectNames?: string[]; // Names of projects if <= 3
  totalAmount: number;
  taxAmount?: number | null;
  taxAmountOverride?: number | string | null;
  taxRate?: number | string | null;
  discountAmount?: number;
  invoicingMode: 'client' | 'project';
  status: string;
  finalizedAt?: string | null;
  finalizedBy?: string | null;
  notes?: string | null;
  exportedToQBO: boolean;
  exportedAt?: string;
  glInvoiceNumber?: string | null;
  asOfDate?: string | null;
  paymentStatus: 'unpaid' | 'partial' | 'paid';
  paymentDate?: string;
  paymentAmount?: number;
  paymentNotes?: string;
  paymentUpdatedBy?: string;
  paymentUpdatedAt?: string;
  createdAt: string;
}

interface DiscountSettings {
  defaultDiscountType?: 'percent' | 'amount';
  defaultDiscountValue?: string;
}

// Remove mock data - now using real API calls

export default function Billing() {
  const [startDate, setStartDate] = useState(getTodayBusinessDate());
  const [endDate, setEndDate] = useState(getTodayBusinessDate());
  const [newBatchOpen, setNewBatchOpen] = useState(false);
  const [invoicingMode, setInvoicingMode] = useState<'client' | 'project'>('client');
  const [batchType, setBatchType] = useState<'services' | 'expenses' | 'mixed' | 'milestone'>('mixed');
  const [selectedClients, setSelectedClients] = useState<string[]>([]);
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);
  const [selectedMilestones, setSelectedMilestones] = useState<string[]>([]);
  const [milestoneClientFilter, setMilestoneClientFilter] = useState<string | null>(null);
  const [milestoneIncludeTime, setMilestoneIncludeTime] = useState(false);
  const [milestoneMarkCovered, setMilestoneMarkCovered] = useState(false);
  const [discountType, setDiscountType] = useState<'percent' | 'amount'>('percent');
  const [discountValue, setDiscountValue] = useState('');
  const [taxRate, setTaxRate] = useState('9.3'); // Default tax rate of 9.3%
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [selectedBatch, setSelectedBatch] = useState<InvoiceBatchData | null>(null);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [batchToDelete, setBatchToDelete] = useState<InvoiceBatchData | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [batchSearch, setBatchSearch] = useState('');
  const [batchStatusFilter, setBatchStatusFilter] = useState<string>('all');
  const [batchPaymentFilter, setBatchPaymentFilter] = useState<string>('all');
  const [batchYearFilter, setBatchYearFilter] = useState<string>('all');
  const [batchClientFilter, setBatchClientFilter] = useState<string>('all');
  const [batchPage, setBatchPage] = useState(1);
  const [isDownloadingTemplate, setIsDownloadingTemplate] = useState(false);
  const [batchSortField, setBatchSortField] = useState<'gl' | 'asOfDate' | 'amount' | null>(null);
  const [batchSortDir, setBatchSortDir] = useState<'asc' | 'desc'>('desc');

  const handleBatchSort = (field: 'gl' | 'asOfDate' | 'amount') => {
    if (batchSortField === field) {
      setBatchSortDir(d => d === 'asc' ? 'desc' : 'asc');
    } else {
      setBatchSortField(field);
      setBatchSortDir(field === 'amount' ? 'desc' : 'asc');
    }
    setBatchPage(1);
  };

  const SortIcon = ({ field }: { field: 'gl' | 'asOfDate' | 'amount' }) => {
    if (batchSortField !== field) return <ArrowUpDown className="ml-1 h-3 w-3 opacity-40 inline" />;
    return batchSortDir === 'asc'
      ? <ArrowUp className="ml-1 h-3 w-3 inline" />
      : <ArrowDown className="ml-1 h-3 w-3 inline" />;
  };
  const BATCHES_PER_PAGE = 25;
  
  const { canViewPricing, user } = useAuth();
  const { toast } = useToast();
  const search = useSearch();

  // Deep-link: if ?milestoneId= is in the URL, pre-open the create batch dialog for that milestone
  useEffect(() => {
    const params = new URLSearchParams(search);
    const milestoneId = params.get('milestoneId');
    if (milestoneId) {
      setBatchType('milestone');
      setSelectedMilestones([milestoneId]);
      setNewBatchOpen(true);
    }
  }, [search]);

  const { data: projects = [] } = useQuery({
    queryKey: ["/api/projects"],
  });

  const { data: clients = [] } = useQuery({
    queryKey: ["/api/clients"],
  });

  const { data: invoiceBatches = [], error: batchesError, isLoading: batchesLoading } = useQuery<InvoiceBatchData[]>({
    queryKey: ["/api/invoice-batches"],
  });

  // Fetch unbilled items summary from the same API endpoint as the detailed view
  const { data: unbilledData } = useQuery<UnbilledItemsResponse>({
    queryKey: ["/api/billing/unbilled-items"],
  });

  // Fetch default discount settings
  const { data: discountSettings } = useQuery<DiscountSettings>({
    queryKey: ["/api/invoice-batches/discount-settings"],
  });

  // Fetch all payment milestones from all projects
  const { data: allPaymentMilestones = [], isLoading: milestonesLoading } = useQuery<any[]>({
    queryKey: ["/api/payment-milestones/all"],
    enabled: batchType === 'milestone',
  });

  // Update discount values when settings are loaded
  useEffect(() => {
    if (discountSettings?.defaultDiscountType) {
      setDiscountType(discountSettings.defaultDiscountType);
    }
    if (discountSettings?.defaultDiscountValue) {
      setDiscountValue(discountSettings.defaultDiscountValue);
    }
  }, [discountSettings]);

  // Function to open payment dialog
  const handleOpenPaymentDialog = (batch: InvoiceBatchData) => {
    setSelectedBatch(batch);
    setPaymentDialogOpen(true);
  };

  // Function to get payment status badge
  const getPaymentStatusBadge = (paymentStatus: 'unpaid' | 'partial' | 'paid') => {
    switch (paymentStatus) {
      case 'paid':
        return <Badge className="bg-green-100 text-green-800 hover:bg-green-100">Paid</Badge>;
      case 'partial':
        return <Badge className="bg-yellow-100 text-yellow-800 hover:bg-yellow-100">Partial</Badge>;
      default:
        return <Badge className="bg-red-100 text-red-800 hover:bg-red-100">Unpaid</Badge>;
    }
  };

  // Helper function for status badges
  const getStatusBadge = (batch: any) => {
    if (batch.exportedToQBO) {
      return (
        <Badge variant="default" className="text-xs bg-purple-100 text-purple-800 dark:bg-purple-900 dark:text-purple-100">
          <CheckCircle className="w-3 h-3 mr-1" />
          Exported
        </Badge>
      );
    }
    
    switch (batch.status) {
      case 'finalized':
        return (
          <Badge variant="default" className="text-xs bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-100">
            <Lock className="w-3 h-3 mr-1" />
            Finalized
          </Badge>
        );
      case 'reviewed':
        return (
          <Badge variant="default" className="text-xs bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-100">
            <FileText className="w-3 h-3 mr-1" />
            Reviewed
          </Badge>
        );
      default:
        return (
          <Badge variant="secondary" className="text-xs">
            <FileText className="w-3 h-3 mr-1" />
            Draft
          </Badge>
        );
    }
  };

  const createBatchMutation = useMutation({
    mutationFn: async (data: { 
      batchId: string; 
      startDate: string; 
      endDate: string; 
      invoicingMode: 'client' | 'project';
      batchType: 'services' | 'expenses' | 'mixed' | 'milestone';
      milestoneIds?: string[];
      discountPercent?: string; 
      discountAmount?: string;
      taxRate?: string;
      includeTimeEntries?: boolean;
      markTimeEntriesCovered?: boolean;
    }) => {
      // Handle milestone invoice generation via combined endpoint (1 or more milestones)
      if (data.batchType === 'milestone' && data.milestoneIds && data.milestoneIds.length > 0) {
        const response = await apiRequest(`/api/payment-milestones/generate-combined-invoice`, {
          method: 'POST',
          body: JSON.stringify({
            milestoneIds: data.milestoneIds,
            startDate: data.startDate,
            endDate: data.endDate,
            taxRate: data.taxRate,
            discountPercent: data.discountPercent,
            discountAmount: data.discountAmount,
            includeTimeEntries: data.includeTimeEntries,
            markTimeEntriesCovered: data.markTimeEntriesCovered,
          })
        });
        return response;
      }
      
      // Standard batch creation for services/expenses
      const batchResponse = await apiRequest('/api/invoice-batches', {
        method: 'POST',
        body: JSON.stringify(data)
      });
      
      // Then generate invoices for selected clients or projects
      const hasSelections = (data.invoicingMode === 'client' && selectedClients.length > 0) ||
                           (data.invoicingMode === 'project' && selectedProjects.length > 0);
      
      if (hasSelections) {
        const generateResponse = await apiRequest(`/api/invoice-batches/${data.batchId}/generate`, {
          method: 'POST',
          body: JSON.stringify({
            clientIds: data.invoicingMode === 'client' ? selectedClients : [],
            projectIds: data.invoicingMode === 'project' ? selectedProjects : [],
            invoicingMode: data.invoicingMode
          })
        });
        return generateResponse;
      }
      
      return batchResponse;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['/api/invoice-batches'] });
      queryClient.invalidateQueries({ queryKey: ['/api/billing/unbilled-items'] });
      queryClient.invalidateQueries({ queryKey: ['/api/payment-milestones/all'] });
      
      // Invalidate project-specific payment milestones for all milestones in the batch
      if (data.milestones?.length > 0) {
        for (const m of data.milestones) {
          if (m.projectId) {
            queryClient.invalidateQueries({ queryKey: [`/api/projects/${m.projectId}/payment-milestones`] });
          }
        }
      } else if (data.milestone?.projectId) {
        queryClient.invalidateQueries({ queryKey: [`/api/projects/${data.milestone.projectId}/payment-milestones`] });
      }
      
      const message = data.invoicesCreated 
        ? `Generated ${data.invoicesCreated} invoices. Billed ${data.timeEntriesBilled} time entries and ${data.expensesBilled} expenses for a total of $${Math.round(data.totalAmount).toLocaleString()}.`
        : data.milestonesCount
        ? `Invoice created for ${data.milestonesCount} payment milestone${data.milestonesCount !== 1 ? 's' : ''}.`
        : data.batch 
        ? `Invoice created for payment milestone: ${data.milestone?.name || 'Unknown'}`
        : "Invoice batch created successfully.";
      
      toast({
        title: "Invoice batch created",
        description: message,
      });
      setNewBatchOpen(false);
      setSelectedClients([]);
      setSelectedProjects([]);
      setSelectedMilestones([]);
      setMilestoneClientFilter(null);
      setMilestoneIncludeTime(false);
      setMilestoneMarkCovered(false);
      setDiscountValue('');
    },
    onError: (error: any) => {
      toast({
        title: "Failed to create invoice batch",
        description: error.message || "Please check your input and try again.",
        variant: "destructive",
      });
    }
  });

  const deleteBatchMutation = useMutation({
    mutationFn: async (batchId: string) => {
      return await apiRequest(`/api/invoice-batches/${batchId}`, {
        method: 'DELETE'
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/invoice-batches'] });
      queryClient.invalidateQueries({ queryKey: ['/api/billing/unbilled-items'] });
      toast({
        title: "Invoice batch deleted",
        description: "The invoice batch has been deleted successfully.",
      });
    },
    onError: (error: any) => {
      toast({
        title: "Failed to delete invoice batch",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  });

  const resyncBilledFlagsMutation = useMutation({
    mutationFn: async () => {
      return await apiRequest('/api/billing/resync-billed-flags', {
        method: 'POST'
      });
    },
    onSuccess: async (response: any) => {
      const data = typeof response === 'object' ? response : await response;
      queryClient.invalidateQueries({ queryKey: ['/api/billing/unbilled-items'] });
      queryClient.invalidateQueries({ queryKey: ['/api/billing/project-summaries'] });
      toast({
        title: "Billed flags resynced",
        description: `${data.expensesSynced || 0} expenses and ${data.timeEntriesSynced || 0} time entries were corrected.`,
      });
    },
    onError: (error: any) => {
      toast({
        title: "Failed to resync billed flags",
        description: error.message || "Please try again.",
        variant: "destructive",
      });
    }
  });

  const handleDeleteBatch = (batch: InvoiceBatchData) => {
    if (batch.status === 'finalized') {
      toast({
        title: "Cannot delete finalized batch",
        description: "Finalized batches cannot be deleted. Contact an admin to unfinalize first.",
        variant: "destructive",
      });
      return;
    }
    
    setBatchToDelete(batch);
    setDeleteConfirmText('');
    setDeleteDialogOpen(true);
  };

  const confirmDeleteBatch = () => {
    if (batchToDelete && deleteConfirmText === batchToDelete.batchId) {
      deleteBatchMutation.mutate(batchToDelete.batchId);
      setDeleteDialogOpen(false);
      setBatchToDelete(null);
      setDeleteConfirmText('');
    }
  };

  const handleTemplateDownload = async () => {
    setIsDownloadingTemplate(true);
    try {
      await downloadFile("/api/time-entries/template", "time-entries-template.xlsx");
    } catch {
      toast({ title: "Download failed", description: "Could not download the template. Please try again.", variant: "destructive" });
    } finally {
      setIsDownloadingTemplate(false);
    }
  };

  const handleCreateBatch = () => {
    // Validate date range
    if (!startDate || !endDate) {
      toast({
        title: "Invalid date range",
        description: "Please select both start and end dates.",
        variant: "destructive",
      });
      return;
    }
    
    if (new Date(startDate) > new Date(endDate)) {
      toast({
        title: "Invalid date range",
        description: "Start date must be before end date.",
        variant: "destructive",
      });
      return;
    }
    
    // Validate selections
    if (batchType === 'milestone') {
      if (selectedMilestones.length === 0) {
        toast({
          title: "No milestone selected",
          description: "Please select at least one payment milestone to invoice.",
          variant: "destructive",
        });
        return;
      }
    } else {
      const hasSelections = (invoicingMode === 'client' && selectedClients.length > 0) ||
                           (invoicingMode === 'project' && selectedProjects.length > 0);
      
      if (!hasSelections) {
        toast({
          title: "No selection made",
          description: `Please select at least one ${invoicingMode}.`,
          variant: "destructive",
        });
        return;
      }
    }
    
    const batchId = `INV-${startDate.replace(/-/g, '')}-${Date.now().toString().slice(-4)}`;
    
    createBatchMutation.mutate({
      batchId,
      startDate,
      endDate,
      invoicingMode,
      batchType,
      milestoneIds: selectedMilestones.length > 0 ? selectedMilestones : undefined,
      discountPercent: discountType === 'percent' ? discountValue : undefined,
      discountAmount: discountType === 'amount' ? discountValue : undefined,
      taxRate: taxRate || '9.3', // Default to 9.3% if not provided
      includeTimeEntries: milestoneIncludeTime,
      markTimeEntriesCovered: milestoneMarkCovered,
    });
  };

  return (
    <Layout>
      <div className="space-y-6">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-3xl font-bold" data-testid="billing-title">Billing & Invoicing</h2>
            <p className="text-muted-foreground" data-testid="billing-subtitle">
              Create invoice batches and manage client billing
            </p>
            {(user?.role === 'admin' || user?.role === 'billing-admin') && (
              <Link href="/billing-reconciliation" className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline">
                <FileText className="h-4 w-4" />Review billing reconciliation
              </Link>
            )}
          </div>
          <div className="flex space-x-3">
            <Dialog open={newBatchOpen} onOpenChange={setNewBatchOpen}>
              <DialogTrigger asChild>
                <Button data-testid="button-new-invoice-batch">
                  <Plus className="w-4 h-4 mr-2" />
                  New Invoice Batch
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col" data-testid="new-batch-modal">
                <DialogHeader>
                  <DialogTitle>Create Invoice Batch</DialogTitle>
                </DialogHeader>
                <div className="space-y-6 overflow-y-auto flex-1 pr-2">
                  {/* Date Range */}
                  <div className="space-y-4">
                    <div className="flex items-center space-x-2">
                      <Calendar className="w-4 h-4" />
                      <Label className="text-base font-medium">Billing Period</Label>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Start Date</Label>
                        <Input 
                          type="date" 
                          value={startDate}
                          onChange={(e) => setStartDate(e.target.value)}
                          data-testid="input-start-date"
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>End Date</Label>
                        <Input 
                          type="date" 
                          value={endDate}
                          onChange={(e) => setEndDate(e.target.value)}
                          data-testid="input-end-date"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Invoicing Mode */}
                  <div className="space-y-4">
                    <Label className="text-base font-medium">Invoicing Mode</Label>
                    <RadioGroup 
                      value={invoicingMode} 
                      onValueChange={(value: 'client' | 'project') => {
                        setInvoicingMode(value);
                        setSelectedClients([]);
                        setSelectedProjects([]);
                      }}
                      className="flex space-x-6"
                      data-testid="radio-invoicing-mode"
                    >
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="client" id="mode-client" />
                        <Label htmlFor="mode-client" className="flex items-center cursor-pointer">
                          <Building className="w-4 h-4 mr-2" />
                          Client-based (one invoice per client)
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="project" id="mode-project" />
                        <Label htmlFor="mode-project" className="flex items-center cursor-pointer">
                          <FolderOpen className="w-4 h-4 mr-2" />
                          Project-based (one invoice per project)
                        </Label>
                      </div>
                    </RadioGroup>
                  </div>

                  {/* Batch Type */}
                  <div className="space-y-4">
                    <Label className="text-base font-medium">Invoice Type</Label>
                    <RadioGroup 
                      value={batchType} 
                      onValueChange={(value: 'services' | 'expenses' | 'mixed' | 'milestone') => {
                        setBatchType(value);
                        // Expense invoices are never taxed - auto-set tax rate to 0
                        if (value === 'expenses') {
                          setTaxRate('0');
                        } else if (taxRate === '0') {
                          // Reset to default when switching away from expenses
                          setTaxRate('9.3');
                        }
                      }}
                      className="space-y-3"
                      data-testid="radio-batch-type"
                    >
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="services" id="type-services" />
                        <Label htmlFor="type-services" className="flex items-center cursor-pointer">
                          <Users className="w-4 h-4 mr-2" />
                          Services Only (time entries)
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="expenses" id="type-expenses" />
                        <Label htmlFor="type-expenses" className="flex items-center cursor-pointer">
                          <Receipt className="w-4 h-4 mr-2" />
                          Expenses Only (with vendor information)
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="mixed" id="type-mixed" />
                        <Label htmlFor="type-mixed" className="flex items-center cursor-pointer">
                          <Layers className="w-4 h-4 mr-2" />
                          Mixed (both services and expenses)
                        </Label>
                      </div>
                      <div className="flex items-center space-x-2">
                        <RadioGroupItem value="milestone" id="type-milestone" />
                        <Label htmlFor="type-milestone" className="flex items-center cursor-pointer">
                          <DollarSign className="w-4 h-4 mr-2" />
                          Payment Milestone (fixed amount)
                        </Label>
                      </div>
                    </RadioGroup>
                  </div>

                  {/* Payment Milestone Selection - client first, then checkboxes */}
                  {batchType === 'milestone' && (() => {
                    if (milestonesLoading) {
                      return (
                        <div className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
                          <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                          Loading payment milestones...
                        </div>
                      );
                    }

                    // Build client list DIRECTLY from milestone data — no cross-API join needed.
                    // clientId/clientName come from the backend via the project's joined client row.
                    const clientMap = new Map<string, { id: string; name: string }>();
                    for (const pm of allPaymentMilestones) {
                      const key = pm.clientId || '__no_client__';
                      if (!clientMap.has(key)) {
                        clientMap.set(key, {
                          id: key,
                          name: pm.clientName || (pm.clientId ? pm.clientId : 'No client assigned'),
                        });
                      }
                    }
                    const clientList = [...clientMap.values()].sort((a, b) => a.name.localeCompare(b.name));

                    // Show ALL milestones — non-invoiceable ones are visually disabled.
                    // The backend validates status; we just inform the user here.
                    const filteredMilestones = milestoneClientFilter
                      ? allPaymentMilestones.filter((pm: any) =>
                          (pm.clientId || '__no_client__') === milestoneClientFilter
                        )
                      : [];

                    const isInvoiceable = (pm: any) =>
                      !pm.invoiceStatus || pm.invoiceStatus === 'planned';

                    const selectableMilestones = filteredMilestones.filter(isInvoiceable);

                    const selectedTotal = filteredMilestones
                      .filter((pm: any) => selectedMilestones.includes(pm.id))
                      .reduce((sum: number, pm: any) => sum + parseFloat(pm.amount || '0'), 0);

                    return (
                      <div className="space-y-3">
                        {/* Step 1 — Client */}
                        <div className="space-y-1.5">
                          <Label>Client</Label>
                          <Select
                            value={milestoneClientFilter || ''}
                            onValueChange={(v) => {
                              setMilestoneClientFilter(v || null);
                              setSelectedMilestones([]);
                            }}
                          >
                            <SelectTrigger data-testid="select-milestone-client">
                              <SelectValue placeholder="Select a client first..." />
                            </SelectTrigger>
                            <SelectContent>
                              {clientList.map((c) => {
                                const count = allPaymentMilestones.filter(
                                  (pm: any) => (pm.clientId || '__no_client__') === c.id
                                ).length;
                                return (
                                  <SelectItem key={c.id} value={c.id}>
                                    {c.name}
                                    <span className="ml-1 text-muted-foreground">({count})</span>
                                  </SelectItem>
                                );
                              })}
                              {clientList.length === 0 && (
                                <SelectItem value="__none__" disabled>No payment milestones found</SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Step 2 — Milestones for chosen client */}
                        {milestoneClientFilter && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <Label>Payment Milestones</Label>
                              {selectableMilestones.length > 1 && (
                                <button
                                  type="button"
                                  className="text-xs text-primary underline-offset-2 hover:underline"
                                  onClick={() => {
                                    const selectableIds = selectableMilestones.map((pm: any) => pm.id);
                                    if (selectableIds.every((id: string) => selectedMilestones.includes(id))) {
                                      setSelectedMilestones([]);
                                    } else {
                                      setSelectedMilestones(selectableIds);
                                    }
                                  }}
                                >
                                  {selectableMilestones.every((pm: any) => selectedMilestones.includes(pm.id))
                                    ? 'Deselect all' : 'Select all'}
                                </button>
                              )}
                            </div>
                            <div className="border border-border rounded-lg divide-y max-h-56 overflow-y-auto">
                              {filteredMilestones.map((pm: any) => {
                                const invoiceable = isInvoiceable(pm);
                                const statusLabel = pm.invoiceStatus === 'invoiced' ? 'Invoiced'
                                  : pm.invoiceStatus === 'paid' ? 'Paid'
                                  : pm.invoiceStatus === 'draft' ? 'Draft'
                                  : null;
                                return (
                                  <label
                                    key={pm.id}
                                    className={`flex items-center gap-3 px-3 py-2.5 transition-colors ${
                                      invoiceable
                                        ? 'cursor-pointer hover:bg-muted/40'
                                        : 'cursor-not-allowed opacity-60 bg-muted/20'
                                    }`}
                                  >
                                    <Checkbox
                                      checked={selectedMilestones.includes(pm.id)}
                                      disabled={!invoiceable}
                                      onCheckedChange={(checked) => {
                                        if (!invoiceable) return;
                                        setSelectedMilestones(prev =>
                                          checked ? [...prev, pm.id] : prev.filter(id => id !== pm.id)
                                        );
                                      }}
                                    />
                                    <div className="flex-1 min-w-0">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-sm font-medium leading-none">{pm.name}</span>
                                        {statusLabel && (
                                          <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">
                                            {statusLabel}
                                          </Badge>
                                        )}
                                      </div>
                                      <div className="text-xs text-muted-foreground mt-0.5 truncate">{pm.projectName}</div>
                                    </div>
                                    <div className="text-sm font-semibold shrink-0">
                                      ${Number(pm.amount || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                  </label>
                                );
                              })}
                              {filteredMilestones.length === 0 && (
                                <div className="px-3 py-4 text-sm text-muted-foreground text-center">
                                  No payment milestones for this client
                                </div>
                              )}
                            </div>
                            {selectedMilestones.length > 0 && (
                              <div className="flex items-center justify-between text-sm pt-1">
                                <span className="text-muted-foreground">
                                  {selectedMilestones.length} milestone{selectedMilestones.length !== 1 ? 's' : ''} selected
                                </span>
                                <span className="font-semibold">
                                  Total: ${selectedTotal.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Fixed-bid time entry options — shown when batchType is milestone and all selected milestones are from fixed-bid projects */}
                  {batchType === 'milestone' && selectedMilestones.length > 0 && (() => {
                    const selectedPms = allPaymentMilestones.filter((pm: any) => selectedMilestones.includes(pm.id));
                    const allFixedBid = selectedPms.length > 0 && selectedPms.every(
                      (pm: any) => pm.commercialScheme === 'milestone' || pm.commercialScheme === 'fixed-price'
                    );
                    if (!allFixedBid) return null;
                    return (
                      <div className="border border-border rounded-lg p-3 space-y-3 bg-muted/30">
                        <p className="text-sm font-medium text-muted-foreground">Fixed-bid time entry options</p>
                        <label className="flex items-start gap-3 cursor-pointer">
                          <Checkbox
                            checked={milestoneIncludeTime}
                            onCheckedChange={(v) => setMilestoneIncludeTime(!!v)}
                            className="mt-0.5"
                          />
                          <div>
                            <div className="text-sm font-medium">Include time entries on invoice (no line cost)</div>
                            <div className="text-xs text-muted-foreground">Adds informational $0 time lines for client transparency</div>
                          </div>
                        </label>
                        <label className="flex items-start gap-3 cursor-pointer">
                          <Checkbox
                            checked={milestoneMarkCovered}
                            onCheckedChange={(v) => setMilestoneMarkCovered(!!v)}
                            className="mt-0.5"
                          />
                          <div>
                            <div className="text-sm font-medium">Mark time entries in this period as covered</div>
                            <div className="text-xs text-muted-foreground">Flags all billable time in the date range as accounted for by this milestone — removes them from unbilled views</div>
                          </div>
                        </label>
                      </div>
                    );
                  })()}

                  {/* Batch ID */}
                  <div className="space-y-2">
                    <Label>Batch ID</Label>
                    <Input 
                      value={`INV-${startDate.replace(/-/g, '')}-${String((invoiceBatches as any[]).length + 1).padStart(3, '0')}`}
                      disabled
                      data-testid="input-batch-id"
                    />
                  </div>

                  {/* Client/Project Selection - hidden for milestone invoices */}
                  {batchType !== 'milestone' && invoicingMode === 'client' ? (
                    <div className="space-y-2">
                      <Label>Select Clients</Label>
                      <div className="border border-border rounded-lg p-4 max-h-48 overflow-y-auto">
                        {(projects as any[])?.reduce((clients: any[], project: any) => {
                          if (!clients.find((c: any) => c.id === project.client.id)) {
                            clients.push(project.client);
                          }
                          return clients;
                        }, [] as any[]).map((client: any) => (
                          <div key={client.id} className="flex items-center space-x-2 py-2">
                            <Checkbox
                              id={client.id}
                              checked={selectedClients.includes(client.id)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setSelectedClients([...selectedClients, client.id]);
                                } else {
                                  setSelectedClients(selectedClients.filter(id => id !== client.id));
                                }
                              }}
                              data-testid={`checkbox-client-${client.id}`}
                            />
                            <Label htmlFor={client.id} className="flex-1">
                              <div className="font-medium">{client.name}</div>
                              <div className="text-sm text-muted-foreground">
                                {(projects as any[])?.filter((p: any) => p.client.id === client.id).length} project(s)
                              </div>
                            </Label>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : batchType !== 'milestone' && invoicingMode === 'project' ? (
                    <div className="space-y-2">
                      <Label>Select Projects</Label>
                      <div className="border border-border rounded-lg p-4 max-h-48 overflow-y-auto">
                        {(projects as any[])?.filter((project: any) => project.status === 'active').map((project: any) => (
                          <div key={project.id} className="flex items-center space-x-2 py-2">
                            <Checkbox
                              id={project.id}
                              checked={selectedProjects.includes(project.id)}
                              onCheckedChange={(checked) => {
                                if (checked) {
                                  setSelectedProjects([...selectedProjects, project.id]);
                                } else {
                                  setSelectedProjects(selectedProjects.filter(id => id !== project.id));
                                }
                              }}
                              data-testid={`checkbox-project-${project.id}`}
                            />
                            <Label htmlFor={project.id} className="flex-1">
                              <div className="font-medium">
                                {(project.client.shortName || project.client.name)} | {project.name}
                              </div>
                              <div className="text-sm text-muted-foreground">
                                {project.client.name}
                              </div>
                            </Label>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="space-y-4">
                    <Label>Discount (Optional)</Label>
                    <div className="flex space-x-2">
                      <Select value={discountType} onValueChange={(value: 'percent' | 'amount') => setDiscountType(value)}>
                        <SelectTrigger className="w-32" data-testid="select-discount-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="percent">Percent</SelectItem>
                          <SelectItem value="amount">Amount</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        placeholder={discountType === 'percent' ? '5' : '1000'}
                        value={discountValue}
                        onChange={(e) => setDiscountValue(e.target.value)}
                        data-testid="input-discount-value"
                      />
                    </div>
                  </div>

                  <div className="space-y-4">
                    <Label>Tax Rate (%)</Label>
                    <Input
                      type="number"
                      placeholder="9.3"
                      value={taxRate}
                      onChange={(e) => setTaxRate(e.target.value)}
                      data-testid="input-tax-rate"
                      step="0.1"
                      disabled={batchType === 'expenses'}
                    />
                    <p className="text-sm text-muted-foreground">
                      {batchType === 'expenses' 
                        ? 'Expense reimbursements are not taxable' 
                        : 'Tax is applied at the batch level to the total invoice amount (default: 9.3%)'}
                    </p>
                  </div>

                </div>
                <div className="flex justify-end space-x-3 pt-4 border-t shrink-0">
                  <Button variant="outline" onClick={() => setNewBatchOpen(false)} data-testid="button-cancel-batch">
                    Cancel
                  </Button>
                  <Button onClick={handleCreateBatch} data-testid="button-create-batch">
                    Create Batch
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
            <Button 
              variant="outline" 
              data-testid="button-export-report"
              onClick={handleTemplateDownload}
              disabled={isDownloadingTemplate}
            >
              {isDownloadingTemplate
                ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                : <Download className="w-4 h-4 mr-2" />}
              Export Report
            </Button>
          </div>
        </div>

        {/* Summary Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <Card data-testid="card-unbilled-hours">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Unbilled Hours</p>
                  <p className="text-2xl font-bold" data-testid="value-unbilled-hours">
                    {unbilledData?.totals?.timeHours?.toFixed(2) || '0'}
                  </p>
                </div>
                <div className="w-12 h-12 bg-destructive/10 rounded-lg flex items-center justify-center">
                  <Clock className="text-destructive" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-2">Requires attention</p>
            </CardContent>
          </Card>

          <Card data-testid="card-unbilled-revenue">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Unbilled Revenue</p>
                  <p className="text-2xl font-bold" data-testid="value-unbilled-revenue">
                    {canViewPricing ? `$${(unbilledData?.totals?.timeAmount || 0).toLocaleString()}` : '***'}
                  </p>
                </div>
                <div className="w-12 h-12 bg-primary/10 rounded-lg flex items-center justify-center">
                  <DollarSign className="text-primary" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-2">Ready to bill</p>
            </CardContent>
          </Card>

          <Card data-testid="card-unbilled-expenses">
            <CardContent className="p-6">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-muted-foreground">Unbilled Expenses</p>
                  <p className="text-2xl font-bold" data-testid="value-unbilled-expenses">
                    ${(unbilledData?.totals?.expenseAmount || 0).toFixed(2)}
                  </p>
                </div>
                <div className="w-12 h-12 bg-secondary/10 rounded-lg flex items-center justify-center">
                  <Receipt className="text-secondary" />
                </div>
              </div>
              <p className="text-xs text-muted-foreground mt-2">Awaiting reimbursement</p>
            </CardContent>
          </Card>
        </div>

        {/* Billing Management Tabs */}
        <Tabs defaultValue="batches" className="space-y-6">
          <TabsList className="grid w-full grid-cols-4">
            <TabsTrigger value="batches" data-testid="tab-invoice-batches">Invoice Batches</TabsTrigger>
            <TabsTrigger value="unbilled" data-testid="tab-unbilled-items">Unbilled Items</TabsTrigger>
            <TabsTrigger value="manage" data-testid="tab-time-management">Time Management</TabsTrigger>
            <TabsTrigger value="history" data-testid="tab-billing-history">Billing History</TabsTrigger>
          </TabsList>

          <TabsContent value="batches" className="space-y-4">
            <Card data-testid="invoice-batches-table">
              <CardHeader className="pb-3">
                <div className="flex items-center justify-between mb-3">
                  <CardTitle>Invoice Batches</CardTitle>
                  <span className="text-sm text-muted-foreground">{invoiceBatches.length} total</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                    <Input
                      placeholder="Search by batch ID, GL#, client, project..."
                      value={batchSearch}
                      onChange={(e) => { setBatchSearch(e.target.value); setBatchPage(1); }}
                      className="pl-9 h-9"
                      data-testid="input-batch-search"
                    />
                  </div>
                  <Select value={batchStatusFilter} onValueChange={(v) => { setBatchStatusFilter(v); setBatchPage(1); }}>
                    <SelectTrigger className="w-[130px] h-9" data-testid="filter-batch-status">
                      <SelectValue placeholder="Status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Status</SelectItem>
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="reviewed">Reviewed</SelectItem>
                      <SelectItem value="finalized">Finalized</SelectItem>
                      <SelectItem value="exported">Exported</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={batchPaymentFilter} onValueChange={(v) => { setBatchPaymentFilter(v); setBatchPage(1); }}>
                    <SelectTrigger className="w-[130px] h-9" data-testid="filter-batch-payment">
                      <SelectValue placeholder="Payment" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Payment</SelectItem>
                      <SelectItem value="paid">Paid</SelectItem>
                      <SelectItem value="unpaid">Unpaid</SelectItem>
                      <SelectItem value="partial">Partial</SelectItem>
                    </SelectContent>
                  </Select>
                  <Select value={batchClientFilter} onValueChange={(v) => { setBatchClientFilter(v); setBatchPage(1); }}>
                    <SelectTrigger className="w-[150px] h-9" data-testid="filter-batch-client">
                      <SelectValue placeholder="Client" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Clients</SelectItem>
                      {(() => {
                        const clientSet = new Map<string, string>();
                        (invoiceBatches as InvoiceBatchData[]).forEach((b) => {
                          if (b.clientName && !clientSet.has(b.clientName)) {
                            clientSet.set(b.clientName, b.clientName);
                          }
                          b.clientNames?.forEach(cn => {
                            if (cn && !clientSet.has(cn)) clientSet.set(cn, cn);
                          });
                        });
                        return Array.from(clientSet.keys()).sort().map(name => (
                          <SelectItem key={name} value={name}>{name}</SelectItem>
                        ));
                      })()}
                    </SelectContent>
                  </Select>
                  <Select value={batchYearFilter} onValueChange={(v) => { setBatchYearFilter(v); setBatchPage(1); }}>
                    <SelectTrigger className="w-[100px] h-9" data-testid="filter-batch-year">
                      <SelectValue placeholder="Year" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All Years</SelectItem>
                      {(() => {
                        const years = new Set<string>();
                        invoiceBatches.forEach((b: any) => {
                          const yr = b.startDate?.substring(0, 4);
                          if (yr) years.add(yr);
                        });
                        return Array.from(years).sort().reverse().map(yr => (
                          <SelectItem key={yr} value={yr}>{yr}</SelectItem>
                        ));
                      })()}
                    </SelectContent>
                  </Select>
                </div>
              </CardHeader>
              <CardContent>
                {batchesError && (
                  <div className="p-4 mb-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
                    <div className="flex items-start space-x-3">
                      <AlertCircle className="w-5 h-5 text-red-600 dark:text-red-400 mt-0.5" />
                      <div>
                        <p className="font-medium text-red-800 dark:text-red-200">Error loading invoice batches</p>
                        <p className="text-sm text-red-600 dark:text-red-300 mt-1">
                          Unable to fetch invoice batches from the server. Please check the browser console and server logs for details.
                        </p>
                      </div>
                    </div>
                  </div>
                )}
                {batchesLoading && (
                  <div className="text-center py-8">
                    <p className="text-muted-foreground">Loading invoice batches...</p>
                  </div>
                )}
                {!batchesLoading && !batchesError && invoiceBatches.length === 0 && (
                  <div className="text-center py-8">
                    <FileText className="w-12 h-12 mx-auto text-muted-foreground opacity-50 mb-4" />
                    <h3 className="text-lg font-medium mb-2">No invoice batches yet</h3>
                    <p className="text-muted-foreground">Create your first invoice batch to get started.</p>
                  </div>
                )}
                {!batchesLoading && !batchesError && invoiceBatches.length > 0 && (() => {
                  const searchLower = batchSearch.toLowerCase();
                  const filtered = (invoiceBatches as InvoiceBatchData[]).filter((batch) => {
                    if (batchSearch) {
                      const searchableText = [
                        batch.batchId,
                        batch.glInvoiceNumber,
                        batch.clientName,
                        ...(batch.clientNames || []),
                        ...(batch.projectNames || []),
                      ].filter(Boolean).join(' ').toLowerCase();
                      if (!searchableText.includes(searchLower)) return false;
                    }
                    if (batchStatusFilter !== 'all') {
                      if (batchStatusFilter === 'exported' && !batch.exportedToQBO) return false;
                      if (batchStatusFilter !== 'exported' && batch.status !== batchStatusFilter) return false;
                    }
                    if (batchPaymentFilter !== 'all' && (batch.paymentStatus || 'unpaid') !== batchPaymentFilter) return false;
                    if (batchYearFilter !== 'all' && !batch.startDate?.startsWith(batchYearFilter)) return false;
                    if (batchClientFilter !== 'all') {
                      const batchClients = [batch.clientName, ...(batch.clientNames || [])].filter(Boolean);
                      if (!batchClients.includes(batchClientFilter)) return false;
                    }
                    return true;
                  }).sort((a, b) => {
                    if (batchSortField === 'gl') {
                      const glA = parseInt(a.glInvoiceNumber || '0', 10);
                      const glB = parseInt(b.glInvoiceNumber || '0', 10);
                      const cmp = glA - glB;
                      return batchSortDir === 'asc' ? cmp : -cmp;
                    }
                    if (batchSortField === 'asOfDate') {
                      const cmp = (a.asOfDate || '').localeCompare(b.asOfDate || '');
                      return batchSortDir === 'asc' ? cmp : -cmp;
                    }
                    if (batchSortField === 'amount') {
                      const cmp = (a.totalAmount || 0) - (b.totalAmount || 0);
                      return batchSortDir === 'asc' ? cmp : -cmp;
                    }
                    // Default: newest as-of date first
                    const dateA = a.asOfDate || a.createdAt || '';
                    const dateB = b.asOfDate || b.createdAt || '';
                    return dateB.localeCompare(dateA);
                  });

                  const totalPages = Math.ceil(filtered.length / BATCHES_PER_PAGE);
                  const paginated = filtered.slice((batchPage - 1) * BATCHES_PER_PAGE, batchPage * BATCHES_PER_PAGE);

                  if (filtered.length === 0) {
                    return (
                      <div className="text-center py-8">
                        <Search className="w-10 h-10 mx-auto text-muted-foreground opacity-50 mb-3" />
                        <p className="text-muted-foreground">No batches match your filters.</p>
                        <Button variant="link" size="sm" onClick={() => { setBatchSearch(''); setBatchStatusFilter('all'); setBatchPaymentFilter('all'); setBatchClientFilter('all'); setBatchYearFilter('all'); }}>
                          Clear filters
                        </Button>
                      </div>
                    );
                  }

                  return (
                    <div className="space-y-2">
                      <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                          <thead>
                            <tr className="border-b text-left text-muted-foreground">
                              <th className="pb-2 pr-3 font-medium">
                                <button
                                  className="flex items-center hover:text-foreground transition-colors"
                                  onClick={() => handleBatchSort('gl')}
                                >
                                  Batch / GL#<SortIcon field="gl" />
                                </button>
                              </th>
                              <th className="pb-2 pr-3 font-medium">Client / Project</th>
                              <th className="pb-2 pr-3 font-medium">Period</th>
                              <th className="pb-2 pr-3 font-medium">
                                <button
                                  className="flex items-center hover:text-foreground transition-colors"
                                  onClick={() => handleBatchSort('asOfDate')}
                                >
                                  As-Of Date<SortIcon field="asOfDate" />
                                </button>
                              </th>
                              <th className="pb-2 pr-3 font-medium">Status</th>
                              <th className="pb-2 pr-3 font-medium">Payment</th>
                              <th className="pb-2 pr-3 font-medium text-right">
                                <button
                                  className="flex items-center ml-auto hover:text-foreground transition-colors"
                                  onClick={() => handleBatchSort('amount')}
                                >
                                  Net / Tax<SortIcon field="amount" />
                                </button>
                              </th>
                              <th className="pb-2 font-medium"></th>
                            </tr>
                          </thead>
                          <tbody>
                            {paginated.map((batch: InvoiceBatchData) => (
                              <tr
                                key={batch.id}
                                className="border-b border-border/50 hover:bg-accent/30 transition-colors"
                                data-testid={`batch-${batch.id}`}
                              >
                                <td className="py-2.5 pr-3">
                                  <Link href={`/billing/batches/${batch.batchId}`}>
                                    <span className="font-medium text-primary hover:underline cursor-pointer" data-testid={`batch-id-${batch.id}`}>
                                      {batch.batchId}
                                    </span>
                                  </Link>
                                  {batch.glInvoiceNumber && (
                                    <div className="text-xs text-muted-foreground mt-0.5">
                                      GL# {batch.glInvoiceNumber}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 pr-3">
                                  <div className="text-sm" data-testid={`batch-client-${batch.id}`}>
                                    {batch.clientNames && batch.clientNames.length > 0 && batch.clientNames.length <= 3
                                      ? batch.clientNames.join(", ")
                                      : `${batch.clientCount || 0} client${(batch.clientCount || 0) !== 1 ? 's' : ''}`}
                                  </div>
                                  <div className="text-xs text-muted-foreground mt-0.5">
                                    {batch.projectNames && batch.projectNames.length > 0 && batch.projectNames.length <= 3
                                      ? batch.projectNames.join(", ")
                                      : `${batch.projectCount || 0} project${(batch.projectCount || 0) !== 1 ? 's' : ''}`}
                                  </div>
                                </td>
                                <td className="py-2.5 pr-3 whitespace-nowrap">
                                  <div className="text-sm">
                                    {formatBusinessDate(batch.startDate, 'MMM d')} - {formatBusinessDate(batch.endDate, 'MMM d, yyyy')}
                                  </div>
                                </td>
                                <td className="py-2.5 pr-3 whitespace-nowrap">
                                  <div className="text-sm">
                                    {batch.asOfDate ? formatBusinessDate(batch.asOfDate, 'MMM d, yyyy') : (
                                      <span className="text-muted-foreground">-</span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2.5 pr-3">
                                  <div className="flex items-center gap-1.5">
                                    {getStatusBadge(batch)}
                                    <Badge variant="outline" className="text-xs">
                                      {batch.invoicingMode === 'client' ? 'Client' : 'Project'}
                                    </Badge>
                                  </div>
                                </td>
                                <td className="py-2.5 pr-3">
                                  {batch.status === 'finalized' ? (
                                    <div>
                                      {getPaymentStatusBadge(batch.paymentStatus || 'unpaid')}
                                      {batch.paymentDate && (
                                        <div className="text-xs text-muted-foreground mt-0.5">
                                          {formatBusinessDate(batch.paymentDate, 'MMM d, yyyy')}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-muted-foreground text-xs">-</span>
                                  )}
                                </td>
                                <td className="py-2.5 pr-3 text-right whitespace-nowrap">
                                  <span className="font-medium" data-testid={`batch-amount-${batch.id}`}>
                                    {canViewPricing ? `$${Number(batch.totalAmount || 0).toLocaleString()}` : '***'}
                                  </span>
                                  {canViewPricing && Number(batch.taxAmount || 0) > 0 && (
                                    <div className="text-xs text-muted-foreground mt-0.5">
                                      Tax: ${Number(batch.taxAmount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5">
                                  <div className="flex items-center gap-1">
                                    {batch.status === 'finalized' && (
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 px-2"
                                        onClick={() => handleOpenPaymentDialog(batch)}
                                        data-testid={`button-payment-${batch.id}`}
                                        title="Payment"
                                      >
                                        <CreditCard className="w-3.5 h-3.5" />
                                      </Button>
                                    )}
                                    {batch.status !== 'finalized' && user && (user.role === 'admin' || user.role === 'billing-admin') && (
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        className="h-7 px-2 text-destructive hover:text-destructive hover:bg-destructive/10"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          handleDeleteBatch(batch);
                                        }}
                                        disabled={deleteBatchMutation.isPending}
                                        data-testid={`button-delete-batch-${batch.id}`}
                                        title="Delete"
                                      >
                                        <Trash2 className="w-3.5 h-3.5" />
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>

                      {totalPages > 1 && (
                        <div className="flex items-center justify-between pt-3 border-t">
                          <span className="text-sm text-muted-foreground">
                            Showing {(batchPage - 1) * BATCHES_PER_PAGE + 1}-{Math.min(batchPage * BATCHES_PER_PAGE, filtered.length)} of {filtered.length}
                          </span>
                          <div className="flex items-center gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={batchPage <= 1}
                              onClick={() => setBatchPage(p => p - 1)}
                            >
                              <ChevronLeft className="w-4 h-4" />
                            </Button>
                            <span className="text-sm">Page {batchPage} of {totalPages}</span>
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={batchPage >= totalPages}
                              onClick={() => setBatchPage(p => p + 1)}
                            >
                              <ChevronRight className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })()}
              </CardContent>
            </Card>
          </TabsContent>

          <TabsContent value="unbilled" className="space-y-4">
            {user?.role === 'admin' && (
              <div className="flex justify-end">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => resyncBilledFlagsMutation.mutate()}
                  disabled={resyncBilledFlagsMutation.isPending}
                >
                  <CheckCircle className="w-4 h-4 mr-1" />
                  {resyncBilledFlagsMutation.isPending ? 'Resyncing...' : 'Resync Billed Flags'}
                </Button>
              </div>
            )}
            <DetailedUnbilledItems />
          </TabsContent>

          <TabsContent value="manage" className="space-y-4">
            <TimeEntryManagement />
          </TabsContent>

          <TabsContent value="history" className="space-y-4">
            <Card data-testid="billing-history-table">
              <CardHeader>
                <CardTitle>Billing History</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="text-center py-8">
                  <FileText className="w-12 h-12 mx-auto text-muted-foreground opacity-50 mb-4" />
                  <h3 className="text-lg font-medium mb-2">Billing history</h3>
                  <p className="text-muted-foreground">Historical invoice data will appear here.</p>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>

        {/* Payment Status Dialog */}
        {selectedBatch && (
          <PaymentStatusDialog
            open={paymentDialogOpen}
            onClose={() => {
              setPaymentDialogOpen(false);
              setSelectedBatch(null);
            }}
            batch={{
              batchId: selectedBatch.batchId,
              totalAmount: selectedBatch.totalAmount,
              taxAmount: selectedBatch.taxAmount,
              taxAmountOverride: selectedBatch.taxAmountOverride,
              taxRate: selectedBatch.taxRate,
              discountAmount: selectedBatch.discountAmount,
              paymentStatus: selectedBatch.paymentStatus || 'unpaid',
              paymentDate: selectedBatch.paymentDate,
              paymentAmount: selectedBatch.paymentAmount,
              paymentNotes: selectedBatch.paymentNotes,
              status: selectedBatch.status,
            }}
          />
        )}

        {/* Delete Confirmation Dialog */}
        <Dialog open={deleteDialogOpen} onOpenChange={(open) => {
          if (!open) {
            setDeleteDialogOpen(false);
            setBatchToDelete(null);
            setDeleteConfirmText('');
          }
        }}>
          <DialogContent data-testid="dialog-delete-invoice">
            <DialogHeader>
              <DialogTitle>Delete Invoice Batch</DialogTitle>
              <DialogDescription>
                This action cannot be undone. This will permanently delete the invoice batch and all its data.
              </DialogDescription>
            </DialogHeader>
            {batchToDelete && (
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <p className="text-sm">
                    To confirm deletion, please type the invoice ID: <strong>{batchToDelete.batchId}</strong>
                  </p>
                  <Input
                    value={deleteConfirmText}
                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                    placeholder="Type invoice ID to confirm"
                    data-testid="input-delete-confirm"
                  />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setDeleteDialogOpen(false);
                  setBatchToDelete(null);
                  setDeleteConfirmText('');
                }}
                data-testid="button-cancel-delete"
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                onClick={confirmDeleteBatch}
                disabled={!batchToDelete || deleteConfirmText !== batchToDelete.batchId || deleteBatchMutation.isPending}
                data-testid="button-confirm-delete"
              >
                {deleteBatchMutation.isPending ? 'Deleting...' : 'Delete Invoice'}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
    </Layout>
  );
}
